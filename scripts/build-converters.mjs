import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
mkdirSync(root + "public/converters", { recursive: true });
const common = [
  "-O2",
  "-std=c++17",
  "-sMODULARIZE=1",
  "-sEXPORT_ES6=1",
  "-sENVIRONMENT=worker",
  "-sALLOW_MEMORY_GROWTH=1",
  "-sMAXIMUM_MEMORY=1073741824",
  "-sFORCE_FILESYSTEM=1",
  "-sEXPORTED_RUNTIME_METHODS=FS,callMain",
  "-sINVOKE_RUN=0",
  "-sEXIT_RUNTIME=0",
  "-sDISABLE_EXCEPTION_CATCHING=0",
];
for (const [name, files] of [
  ["cbh2pgn", ["vendor/cbh2pgn/cbh2pgn.cpp"]],
  [
    "uncbv",
    [
      "vendor/uncbv/src/main.cpp",
      "vendor/uncbv/src/Huffman.cpp",
      "vendor/uncbv/src/BitArray.cpp",
    ],
  ],
]) {
  const run = spawnSync(
    process.env.EMXX || "em++",
    [...files, ...common, "-o", `public/converters/${name}.mjs`],
    { cwd: root, stdio: "inherit" },
  );
  if (run.error) throw run.error;
  if (run.status) process.exit(run.status);
}
