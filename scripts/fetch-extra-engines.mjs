// Pinned browser ports and matching GPL source. No runtime CDN dependency.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { basename } from "node:path";
const root = new URL("../", import.meta.url);
const engines = JSON.parse(await readFile(new URL("extra-engines.lock.json", import.meta.url), "utf8"));
const hash = (data) => createHash("sha256").update(data).digest("hex");
for (const engine of engines) {
  const directory = new URL(`public/engines/${engine.id}/`, root);
  await mkdir(directory, { recursive: true });
  for (const file of engine.files) {
    const destination = new URL(basename(file.path), directory);
    const current = await readFile(destination).catch(() => null);
    if (current?.length === file.bytes && hash(current) === file.sha256) continue;
    // Text glue is regular Git content; WASM, nets and source archives use Git LFS.
    const host = file.path.endsWith(".js") ? "raw.githubusercontent.com" : "media.githubusercontent.com/media";
    const url = `https://${host}/manthedan/0x88/${engine.portCommit}/${file.path}`;
    console.log(`Downloading ${engine.id}: ${basename(file.path)} (${(file.bytes / 1e6).toFixed(1)} MB)`);
    const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
    if (!response.ok) throw new Error(`${response.status} downloading ${url}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length !== file.bytes || hash(data) !== file.sha256)
      throw new Error(`Integrity check failed for ${file.path}`);
    const temporary = new URL(basename(file.path) + ".tmp", directory);
    await writeFile(temporary, data);
    await rename(temporary, destination);
  }
  await writeFile(new URL("provenance.json", directory), JSON.stringify(engine, null, 2) + "\n");
}
