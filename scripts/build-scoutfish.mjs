import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const native = process.argv.includes("--native");
mkdirSync(root + (native ? "node_modules/.cache" : "public/scoutfish"), { recursive: true });
const files = ["bitboard", "position", "psqt", "scout", "freebase"].map((f) => `vendor/scoutfish/src/${f}.cpp`);
const output = native ? "node_modules/.cache/scoutfish-native" : "public/scoutfish/scoutfish.mjs";
const result = spawnSync(native ? process.env.CXX || "c++" : process.env.EMXX || "em++", [
  ...files, "-std=c++17", "-O2", "-DNDEBUG", "-Wno-deprecated-declarations", "-DIS_64BIT",
  ...native ? [] : ["-sMODULARIZE=1", "-sEXPORT_ES6=1", "-sENVIRONMENT=worker,node", "-sALLOW_MEMORY_GROWTH=1", "-sMAXIMUM_MEMORY=268435456", "-sSTACK_SIZE=1048576", "-sSTACK_OVERFLOW_CHECK=2", "-sFORCE_FILESYSTEM=1", "-lworkerfs.js", "-sEXPORTED_RUNTIME_METHODS=FS,callMain,stackSave,stackRestore", "-sINVOKE_RUN=0", "-sEXIT_RUNTIME=0", "-sDISABLE_EXCEPTION_CATCHING=0"],
  "-o", output,
], { cwd: root, stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
