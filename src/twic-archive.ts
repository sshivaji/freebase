import { MAX_TWIC_BYTES, TWIC_SOURCE, type TwicIssue, type TwicManifest } from './twic-manifest';

export async function openTwicArchive(archive: Blob, issue: TwicIssue, checkedAt: number, signal: AbortSignal) {
  const { BlobReader, ZipReader, Uint8ArrayWriter } = await import('@zip.js/zip.js');
  const zip = new ZipReader(new BlobReader(archive), { useWebWorkers: false, signal });
  const name = `twic${issue.issue}.pgn`;
  try {
    const matches = (await zip.getEntries()).filter(entry => !entry.directory && entry.filename === name);
    if (matches.length !== 1 || matches[0].directory || matches[0].encrypted ||
        matches[0].uncompressedSize < 1 || matches[0].uncompressedSize > MAX_TWIC_BYTES)
      throw new Error('TWIC archive has no valid PGN.');
    const data = Uint8Array.from(await matches[0].getData(new Uint8ArrayWriter(), { checkCrc32: true, signal }));
    const header = new TextDecoder().decode(data.subarray(0, 4096));
    if (!header.includes('[Event ')) throw new Error('TWIC archive has no valid PGN.');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    const manifest: TwicManifest = {
      ...issue, format: 1, file: name, bytes: data.length,
      sha256: Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join(''),
      source: TWIC_SOURCE, checkedAt,
      stale: Date.now() - checkedAt > 60 * 60 * 1000,
    };
    return { manifest, file: new File([data], name, { type: 'application/x-chess-pgn' }) };
  } finally {
    await zip.close();
  }
}
