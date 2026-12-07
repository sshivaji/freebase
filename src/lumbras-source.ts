import opfsWorkerUrl from 'un7z-opfs/worker/opfs-extractor.js?worker&url';
import type { Progress } from './database';
import { validLumbrasRelease } from './lumbras-release';

export const LUMBRAS_SOURCE = 'https://huggingface.co/datasets/Lumbra74/LumbrasGigabaseCCBYNC40';
const catalogUrl = 'https://huggingface.co/api/datasets/Lumbra74/LumbrasGigabaseCCBYNC40?blobs=true';
const maxArchiveBytes = 512 * 1024 * 1024;
const maxPgnBytes = 4 * 1024 * 1024 * 1024;

export async function latestLumbras(signal: AbortSignal) {
  const response = await fetch(catalogUrl, { credentials: 'omit', cache: 'no-cache',
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
  if (!response.ok) throw new Error('Lumbra’s release list is temporarily unavailable.');
  const catalog = await response.json() as { sha: string; lastModified: string;
    siblings?: { rfilename: string; size?: number; lfs?: { sha256: string } }[] };
  const archives = (catalog.siblings ?? []).flatMap(item => {
    const year = Number(/^LumbrasGigabase_OTB_(\d{4})(?:_partial_release)?\.7z$/.exec(item.rfilename)?.[1]);
    const release = { year, sha256: item.lfs?.sha256 ?? '', published: catalog.lastModified };
    return validLumbrasRelease(release) && Number.isSafeInteger(item.size) && item.size! > 0
      ? [{ release, name: item.rfilename, bytes: item.size! }] : [];
  });
  // A versioned URL keeps the archive and its checksum on the same revision.
  const latest = archives.sort((a, b) => b.release.year - a.release.year || a.name.length - b.name.length)[0];
  if (!latest || !/^[a-f0-9]{40}$/.test(catalog.sha)) throw new Error('Lumbra’s feed has no recognizable OTB release.');
  return { ...latest, url: `${LUMBRAS_SOURCE}/resolve/${catalog.sha}/${latest.name}` };
}

export async function openLumbrasArchive(source: Awaited<ReturnType<typeof latestLumbras>>, signal: AbortSignal,
    progress: (value: Progress) => void, importFile: (file: File) => Promise<void>) {
  if (!navigator.storage?.getDirectory) throw new Error('Automatic Lumbra import needs browser storage support.');
  if (source.bytes > maxArchiveBytes) throw new Error('This Lumbra archive is too large for automatic browser import.');
  const root = await navigator.storage.getDirectory() as FileSystemDirectoryHandle & AsyncIterable<[string, FileSystemHandle]>;
  // The caller holds the Lumbra import lock. Clear temporary files from closed tabs.
  for await (const [name] of root) {
    if (/^freebase-lumbras-[0-9a-f-]{36}$/.test(name)) await root.removeEntry(name, { recursive: true });
  }
  const { quota, usage } = await navigator.storage.estimate();
  if (quota !== undefined && usage !== undefined && quota - usage < source.bytes)
    throw new Error('Free up browser storage to install Lumbra’s database.');
  const response = await fetch(source.url, { credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(600_000)]) });
  if (!response.ok || !response.body) throw new Error('Lumbra’s download is temporarily unavailable.');
  const archive = new Uint8Array(source.bytes);
  let received = 0;
  await response.body.pipeTo(new WritableStream<Uint8Array>({ write(chunk) {
    if (received + chunk.length > archive.length) throw new Error('Lumbra’s archive exceeded its expected size.');
    archive.set(chunk, received);
    received += chunk.length;
    progress({ message: 'Downloading Lumbra’s tournament games', current: received, total: archive.length });
  } }), { signal });
  if (received !== archive.length) throw new Error('The Lumbra archive download was incomplete.');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', archive));
  const checksum = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  if (checksum !== source.release.sha256) throw new Error('Lumbra’s archive checksum failed.');
  signal.throwIfAborted();

  const destPath = `freebase-lumbras-${crypto.randomUUID()}`;
  const worker = new Worker(opfsWorkerUrl, { type: 'module' });
  try {
    await new Promise<void>((resolve, reject) => {
      signal.throwIfAborted();
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      worker.onerror = () => reject(new Error('The Lumbra archive extractor could not start.'));
      let unpackedPercent = -1;
      worker.onmessage = ({ data }) => {
        if (data.type === 'error') reject(new Error(data.message || 'Could not unpack Lumbra’s archive.'));
        if (data.type === 'done') resolve();
        if (data.type === 'progress') {
          if (data.totalBytes > maxPgnBytes || (quota !== undefined && usage !== undefined && data.totalBytes > quota - usage)) {
            reject(new Error('There is too little browser storage to unpack this release.'));
            return;
          }
          const percent = Math.floor(data.processedBytes / data.totalBytes * 100);
          if (percent !== unpackedPercent) {
            unpackedPercent = percent;
            progress({ message: 'Unpacking Lumbra’s games', current: data.processedBytes, total: data.totalBytes });
          }
        }
      };
      worker.postMessage({ type: 'extract', archive: archive.buffer, destPath }, [archive.buffer]);
    });
    signal.throwIfAborted();
    const directory = await root.getDirectoryHandle(destPath);
    const file = await (await directory.getFileHandle(source.name.replace(/\.7z$/, '.pgn'))).getFile();
    await importFile(file);
  } finally {
    worker.terminate();
    await root.removeEntry(destPath, { recursive: true }).catch(() => {});
  }
}
