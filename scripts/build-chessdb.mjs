import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
mkdirSync(root + "public/chessdb", { recursive: true });
const files = [
  "bitboard",
  "book",
  "bulk",
  "main",
  "misc",
  "parser",
  "position",
  "uci",
].map((name) => `vendor/chess_db/parser/${name}.cpp`);
if (process.argv.includes("--native")) {
  mkdirSync(root + "node_modules/.cache", { recursive: true });
  const binary =
    root +
    "node_modules/.cache/chessdb-native" +
    (process.platform === "win32" ? ".exe" : "");
  const run = spawnSync(
    process.env.CXX || "c++",
    [
      ...files,
      "-O2",
      "-std=c++17",
      "-DIS_64BIT",
      "-DNDEBUG",
      "-DFREEBASE_INDEX",
      "-o",
      binary,
    ],
    { cwd: root, stdio: "inherit" },
  );
  if (run.error) throw run.error;
  if (run.status) process.exit(run.status);
  const test = spawnSync(
    process.execPath,
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "src/chessdb.test.ts",
      "src/bulk-index.test.ts",
    ],
    {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, FREEBASE_NATIVE_CHESSDB: binary },
    },
  );
  if (test.error) throw test.error;
  process.exit(test.status ?? 1);
}
const run = spawnSync(
  process.env.EMXX || "em++",
  [
    ...files,
    "-O2",
    "-std=c++17",
    "-DIS_64BIT",
    "-DNDEBUG",
    "-DFREEBASE_INDEX",
    "-sMODULARIZE=1",
    "-sEXPORT_ES6=1",
    "-sENVIRONMENT=worker,node",
    "-sALLOW_MEMORY_GROWTH=1",
    "-sMAXIMUM_MEMORY=536870912",
    "-sSTACK_SIZE=1048576",
    "-sSTACK_OVERFLOW_CHECK=2",
    "-sFORCE_FILESYSTEM=1",
    "-lworkerfs.js",
    "-sEXPORTED_RUNTIME_METHODS=FS,callMain,stackSave,stackRestore",
    "-sINVOKE_RUN=0",
    "-sEXIT_RUNTIME=0",
    "-sDISABLE_EXCEPTION_CATCHING=0",
    "-o",
    "public/chessdb/chessdb.mjs",
  ],
  { cwd: root, stdio: "inherit" },
);
if (run.error) throw run.error;
if (run.status) process.exit(run.status);
