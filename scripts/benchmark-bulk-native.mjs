// Compare the same bounded C++ parser/indexer natively and in WebAssembly.
// No database is modified. Output files are confined to an owned temporary directory.
import { open, readFile, writeFile, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
const [filename, mode = "native"] = process.argv.slice(2);
if (!filename || !["native", "wasm"].includes(mode))
  throw new Error(
    "Usage: node scripts/benchmark-bulk-native.mjs file.pgn native|wasm",
  );
const directory = await mkdtemp(path.join(tmpdir(), "freebase-bulk-bench-"));
const native =
  process.env.FREEBASE_NATIVE_CHESSDB ||
  path.resolve("node_modules/.cache/chessdb-native");
let out = [];
const factory =
  mode === "wasm"
    ? (
        await import(
          process.env.FREEBASE_BENCH_WASM
            ? pathToFileURL(path.resolve(process.env.FREEBASE_BENCH_WASM)).href
            : new URL("../public/chessdb/chessdb.mjs", import.meta.url).href
        )
      ).default
    : null;
const m =
  mode === "wasm"
    ? await factory({
        noInitialRun: true,
        print: (s) => out.push(s),
        printErr: () => {},
      })
    : null;
const file = await open(filename, "r"),
  size = (await file.stat()).size;
const started = performance.now();
let offset = 0,
  games = 0,
  rejected = 0,
  positions = 0,
  indexBytes = 0;
const indexHash = createHash("sha256"),
  metadataHash = createHash("sha256");
const timings = {};
try {
  while (offset < size) {
    const bytes = Buffer.alloc(Math.min(4 * 1024 * 1024, size - offset));
    await file.read(bytes, 0, bytes.length, offset);
    let meta, result, binary, metadata;
    if (m) {
      m.FS.writeFile("/input.pgn", bytes);
      out = [];
      m.callMain([
        "bulk-build",
        "/input.pgn",
        "/output",
        offset + bytes.length === size ? "1" : "0",
      ]);
      result = JSON.parse(out.join("\n"));
      metadata = m.FS.readFile("/output.json");
      binary = m.FS.readFile("/output.bin");
      meta = JSON.parse(new TextDecoder().decode(metadata));
      for (const f of ["/input.pgn", "/output.json", "/output.bin"])
        m.FS.unlink(f);
    } else {
      const source = path.join(directory, "input.pgn"),
        prefix = path.join(directory, "output");
      await writeFile(source, bytes);
      result = JSON.parse(
        execFileSync(
          native,
          [
            "bulk-build",
            source,
            prefix,
            offset + bytes.length === size ? "1" : "0",
          ],
          { encoding: "utf8" },
        ),
      );
      metadata = await readFile(prefix + ".json");
      binary = await readFile(prefix + ".bin");
      meta = JSON.parse(metadata.toString("utf8"));
    }
    if (result.error || !meta.consumed)
      throw new Error(result.error || "Incomplete/oversized record");
    indexBytes += binary.length;
    indexHash.update(binary);
    metadataHash.update(metadata);
    for (const [stage, ms] of Object.entries(result.timings || {}))
      timings[stage] = (timings[stage] || 0) + ms;
    offset += meta.consumed;
    games += meta.games.length;
    rejected += meta.games.filter((g) => g.error).length;
    positions += result.positions;
  }
  console.log(
    JSON.stringify(
      {
        filename: path.resolve(filename),
        mode,
        bytes: size,
        games,
        rejected,
        positions,
        indexBytes,
        indexSha256: indexHash.digest("hex"),
        metadataSha256: metadataHash.digest("hex"),
        timings,
        ms: Math.round(performance.now() - started),
      },
      null,
      2,
    ),
  );
} finally {
  await file.close();
  await rm(directory, { recursive: true, force: true });
}
