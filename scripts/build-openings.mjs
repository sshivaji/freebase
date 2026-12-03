// Offline build from the vendored CC0 Lichess opening-name table.
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Chess } from "chess.js";
const root = new URL("../", import.meta.url), vendor = new URL("vendor/chess-openings/", root);
const manifest = JSON.parse(await readFile(new URL("manifest.json", vendor), "utf8"));
const positions = new Map();
let sourceRows = 0, collisions = 0;
for (const file of manifest.files.filter((f) => f.path.endsWith(".tsv"))) {
  const bytes = await readFile(new URL(file.path, vendor));
  if (bytes.length !== file.bytes || createHash("sha256").update(bytes).digest("hex") !== file.sha256)
    throw new Error(`Opening data checksum mismatch: ${file.path}`);
  for (const row of bytes.toString("utf8").trim().split(/\r?\n/).slice(1)) {
    const [eco, name, pgn] = row.split("\t"), board = new Chess();
    board.loadPgn(pgn);
    const fen = board.fen().split(" ").slice(0, 4).join(" ");
    const candidate = [eco, name, board.history().length], previous = positions.get(fen);
    sourceRows++;
    if (previous) collisions++;
    // Prefer the shorter defining route; lexical ordering resolves remaining aliases deterministically.
    if (!previous || candidate[2] < previous[2] || (candidate[2] === previous[2] && name < previous[1])) positions.set(fen, candidate);
  }
}
const directory = new URL("public/openings/", root);
await mkdir(directory, { recursive: true });
const entries = [...positions].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([fen, [eco, name, plies]]) => [fen, eco, name, plies]);
await writeFile(new URL("names.json", directory), JSON.stringify({ version: 1, source: manifest.repository, commit: manifest.commit, entries }) + "\n");
await copyFile(new URL("COPYING.txt", vendor), new URL("COPYING.txt", directory));
await writeFile(new URL("provenance.json", directory), JSON.stringify({ ...manifest, sourceRows, positions: entries.length, aliases: collisions }, null, 2) + "\n");
console.log(`Built ${entries.length} named opening positions from ${sourceRows} rows (${collisions} aliases).`);
