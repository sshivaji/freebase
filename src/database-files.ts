import type { Progress } from "./database";

const databaseExtensions = ["pgn", "epd", "cbv", "cbh"];
const companionExtensions = ["cbg", "cbp", "cbt", "cba"];
const supportedExtensions = [...databaseExtensions, ...companionExtensions];
const archiveExtensions = ["zip", "pgn.gz"];
const importExtensions = [...supportedExtensions, ...archiveExtensions];
const archiveLimit = 256 * 1024 * 1024;
const archiveTooLarge = "These archives expand to more than 256 MB. Extract them first and import the database files.";

export const databaseFileAccept = importExtensions.map(extension => `.${extension}`).join(",");
const hasExtension = (name: string, extensions: string[]) => extensions.some(extension => name.toLowerCase().endsWith(`.${extension}`));

export async function prepareDatabaseFiles(files: File[], signal: AbortSignal, progress: (value: Progress) => void) {
  for (const { name } of files) {
    if (/\.7z$/i.test(name)) throw new Error(`Extract “${name}” first, then import the PGN file inside.`);
    if (/\.cbz$/i.test(name)) throw new Error(`Export “${name}” as PGN or an unencrypted CBV before importing.`);
    if (!hasExtension(name, importExtensions))
      throw new Error(`“${name}” is unsupported. Choose PGN, EPD, ChessBase CBV or CBH files, or a ZIP or PGN.GZ download.`);
  }
  const lead = files.find(file => hasExtension(file.name, databaseExtensions) || hasExtension(file.name, archiveExtensions));
  const missingDatabase = "Choose the .cbh file together with its matching .cbg, .cbp and .cbt files, or choose a .cbv archive.";
  if (!lead) throw new Error(missingDatabase);
  let expanded = 0;
  const prepared: File[] = [];
  for (const file of files) {
    signal.throwIfAborted();
    if (!hasExtension(file.name, archiveExtensions)) {
      prepared.push(file);
      continue;
    }

    const extract = async (name: string, write: (sink: WritableStream<Uint8Array>) => Promise<unknown>) => {
      const message = `Unpacking ${file.name}…`;
      progress({ message });
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      await write(new WritableStream<Uint8Array>({
        write(chunk) {
          expanded += chunk.byteLength;
          if (expanded > archiveLimit) throw new Error(archiveTooLarge);
          chunks.push(Uint8Array.from(chunk));
        },
      }));
      signal.throwIfAborted();
      return new File(chunks, name);
    };

    if (/\.pgn\.gz$/i.test(file.name)) {
      prepared.push(await extract(file.name.slice(0, -3), sink =>
        file.stream().pipeThrough(new DecompressionStream("gzip")).pipeTo(sink, { signal })));
      continue;
    }

    progress({ message: `Reading ${file.name}…` });
    const { BlobReader, ZipReader } = await import("@zip.js/zip.js");
    const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false, signal });
    const entries: File[] = [];
    try {
      for await (const entry of zip.getEntriesGenerator()) {
        signal.throwIfAborted();
        const path = entry.filename.split(/[/\\]/);
        const name = path.at(-1)!;
        if (entry.directory || path.some(part => part === "__MACOSX" || part.startsWith(".")) || !hasExtension(name, supportedExtensions)) continue;
        if (entry.encrypted) throw new Error("Unzip password-protected files before importing them.");
        if (entry.uncompressedSize > archiveLimit - expanded) throw new Error(archiveTooLarge);
        entries.push(await extract(name, sink => entry.getData(sink, {
          checkCrc32: true,
          onprogress: (current, total) => progress({ message: `Unpacking ${file.name}…`, current, total }),
        })));
      }
    } catch (error) {
      signal.throwIfAborted();
      throw new Error(`Could not open “${file.name}”. ${error instanceof Error ? error.message : "Try downloading the ZIP again."}`);
    } finally {
      await zip.close();
    }
    if (!entries.length) throw new Error(`“${file.name}” contains no supported database files.`);
    prepared.push(...entries);
  }

  if (!prepared.some(file => hasExtension(file.name, databaseExtensions)))
    throw new Error(missingDatabase);
  return { name: lead.name.replace(/(?:\.pgn\.gz|\.[^.]+)$/i, ""), files: prepared };
}
