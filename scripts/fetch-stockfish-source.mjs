// Keep the exact build inputs downloadable beside the Stockfish WASM binaries.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rename, copyFile } from "node:fs/promises";
const root = new URL("../", import.meta.url);
const directory = new URL("public/engines/stockfish-source/", root);
const manifest = JSON.parse(await readFile(new URL("stockfish-source.lock.json", import.meta.url), "utf8"));
const rebuild = JSON.parse(await readFile(new URL("stockfish-rebuild.json", import.meta.url), "utf8"));
await mkdir(directory, { recursive: true });
for (const file of manifest.files) {
  const destination = new URL(file.name, directory);
  const valid = (data) => data?.length === file.bytes && createHash("sha256").update(data).digest("hex") === file.sha256;
  if (valid(await readFile(destination).catch(() => null))) continue;
  console.log(`Downloading Stockfish source: ${file.name} (${(file.bytes / 1e6).toFixed(1)} MB)`);
  const response = await fetch(file.url, { signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error(`${response.status} downloading ${file.url}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (!valid(data)) throw new Error(`Integrity check failed for ${file.name}`);
  const temporary = new URL(file.name + ".tmp", directory);
  await writeFile(temporary, data);
  await rename(temporary, destination);
}
await copyFile(new URL("node_modules/stockfish/Copying.txt", root), new URL("COPYING.txt", directory));
await writeFile(new URL("manifest.json", directory), JSON.stringify(manifest, null, 2) + "\n");
await writeFile(new URL("rebuild.json", directory), JSON.stringify(rebuild, null, 2) + "\n");
await writeFile(new URL("stockfish-binaries.sha256", directory), rebuild.files.map(file => `${file.sha256}  src/${file.name}`).join("\n")+"\n");
await writeFile(new URL("index.html", directory), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Stockfish source — Freebase</title>
<style>body{font:16px/1.6 system-ui;max-width:850px;margin:40px auto;padding:0 20px}pre{overflow:auto;background:#eee;padding:15px}a{color:#27695c}</style>
<h1>Stockfish 18 browser source</h1>
<p>Freebase uses the Lite single-thread and full single-thread binaries from <code>${manifest.npmPackage}</code>.
These are the source commit identified by that package's npm gitHead, its build scripts, and all three required neural networks.</p>
<ul>${manifest.files.map((f) => `<li><a href="${f.name}" download>${f.name}</a> · ${(f.bytes / 1e6).toFixed(1)} MB</li>`).join("")}
<li><a href="COPYING.txt">GPLv3 license</a></li><li><a href="manifest.json">Source and network provenance/checksums</a></li><li><a href="rebuild.json">Verified rebuild environment and binary checksums</a></li><li><a href="stockfish-binaries.sha256" download>stockfish-binaries.sha256</a></li></ul>
<h2>Build</h2><p>Download the archive, networks and binary checksum file above into the same directory. Install Node.js, Python 3, GNU Make, Java and Emscripten 3.1.7. Activate that SDK in your shell so emcc/em++ are on PATH. The Linux check used Java 21 and Node 24.19.0. Extract outside another Git checkout, then:</p>
<pre>tar -xzf stockfish-js-source.tar.gz
cp nn-*.nnue stockfish.js-${manifest.sourceCommit}/src/
cd stockfish.js-${manifest.sourceCommit}
npm install --no-save --package-lock=false --ignore-scripts uglify-js@3.19.0
node build.js --single-threaded --no-split --do-not-verify-nets --force
node build.js --single-threaded --lite --no-split --do-not-verify-nets --force
sha256sum -c ../stockfish-binaries.sha256</pre>
<p>See the archive's README and <code>node build.js --help</code> for the upstream build options.
${manifest.provenance}</p><p>Both single-thread JS/WASM pairs were rebuilt byte-for-byte on ${rebuild.checkedAt}. The JS license header embeds the build year (2026 for these artifacts); a different year changes its checksum. Force rebuilding between flavors prevents reuse of objects compiled with the other network settings. The archive has no npm lockfile; the explicit minifier install above supplies its optional build tool.</p><p>The networks are data inputs to the engine. They are provided separately to avoid duplicating the full 109 MB network inside the source archive.</p></html>`);
