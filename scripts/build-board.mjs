import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = resolve(root, ".local-data/board");
const base = "/board/";

await build({
  configFile: false,
  root: resolve(root, "board"),
  base,
  publicDir: false,
  esbuild: { jsx: "automatic" },
  build: { outDir: output, emptyOutDir: true, target: "es2022" },
});
await mkdir(resolve(output, "engines"), { recursive: true });
for (const file of ["stockfish-18-lite-single.js", "stockfish-18-lite-single.wasm"]) {
  await cp(resolve(root, "node_modules/stockfish/bin", file), resolve(output, "engines", file));
}
const files = (await readdir(output, { recursive: true, withFileTypes: true }))
  .filter(file => file.isFile()).map(file => resolve(file.parentPath, file.name).slice(output.length + 1)).sort();
const hash = createHash("sha256");
const worker = await readFile(resolve(root, "board/offline-worker.js"), "utf8");
hash.update(worker);
for (const file of files) {
  hash.update(file);
  hash.update(await readFile(resolve(output, file)));
}
await writeFile(resolve(output, "offline-worker.js"),
  `const REVISION = ${JSON.stringify(hash.digest("hex").slice(0, 16))};\nconst FILES = ${JSON.stringify(files)};\n${worker}`);

await mkdir(resolve(output, "source"), { recursive: true });
execFileSync("tar", ["-czf", resolve(output, "source/chesswizard-board.tar.gz"),
  "board", "LICENSE", "THIRD_PARTY.md", "package.json", "package-lock.json", "scripts/build-board.mjs",
  "public/licenses/chess.js.txt", "public/licenses/chessground.txt", "public/licenses/react.txt",
  "public/licenses/react-dom.txt", "public/licenses/staunton.txt",
  "src/Board.tsx", "src/board-3d.css", "src/assets/staunton", "src/annotations.ts", "src/model.ts",
  "src/report-filters.ts", "src/engine.ts", "src/engine-options.ts", "src/engine-catalog.ts",
], { cwd: root, env: { ...process.env, COPYFILE_DISABLE: "1" } });
