import { copyFile, mkdir } from "node:fs/promises";
const base = new URL("../", import.meta.url);
await mkdir(new URL("public/engines/", base), { recursive: true });
for (const name of [
  "stockfish-18-lite-single.js",
  "stockfish-18-lite-single.wasm",
  "stockfish-18-single.js",
  "stockfish-18-single.wasm",
])
  await copyFile(
    new URL("node_modules/stockfish/bin/" + name, base),
    new URL("public/engines/" + name, base),
  );
await import("./fetch-extra-engines.mjs");
await import("./copy-reckless.mjs");
await import("./fetch-stockfish-source.mjs");
await import("./copy-licenses.mjs");
