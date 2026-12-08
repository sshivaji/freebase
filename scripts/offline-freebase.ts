import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Plugin } from "vite";

export function offlineFreebase(): Plugin {
  let output: string;
  let root: string;
  return {
    name: "freebase-offline",
    apply: "build",
    configResolved(config) {
      root = config.root;
      output = resolve(root, config.build.outDir);
    },
    async closeBundle() {
      const entries = await readdir(resolve(output, "assets"));
      const files = [
        "index.html", ...entries.sort().map(name => "assets/" + name),
        "engines/stockfish-18-lite-single.js", "engines/stockfish-18-lite-single.wasm",
        "chessdb/chessdb.mjs", "chessdb/chessdb.wasm", "scoutfish/scoutfish.mjs", "scoutfish/scoutfish.wasm",
        "scid/scid.mjs?v=1", "scid/scid.wasm?v=1",
        "converters/cbh2pgn.mjs", "converters/cbh2pgn.wasm", "converters/uncbv.mjs", "converters/uncbv.wasm",
        "openings/names.json",
      ];
      const onUse = /^(?:(?:engine-worker|reckless-worker)\.js|engines\/[^/]+\.(?:js|wasm)|engines\/(?:berserk|stormphrax|reckless)\/[^/]+\.(?:js|wasm|nnue|nn|bin))$/;
      const source = await readFile(resolve(root, "board/offline-worker.js"), "utf8");
      const digest = createHash("sha256").update(source).update(onUse.source);
      for (const file of files) digest.update(file).update(await readFile(resolve(output, file.split("?")[0])));
      await writeFile(resolve(output, "offline-worker.js"),
        `const CACHE_PREFIX = "freebase-offline-";\nconst CACHE_ON_USE = ${onUse};\nconst REVISION = ${JSON.stringify(digest.digest("hex").slice(0, 16))};\nconst FILES = ${JSON.stringify(files)};\n` +
        source.replace('"chesswizard-board-"', 'CACHE_PREFIX + new URL(scope).pathname + "-"'));
    },
  };
}
