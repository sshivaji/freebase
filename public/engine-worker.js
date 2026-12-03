// Freebase's UCI bridge for the pinned Emscripten command-facade builds.
// All executable code and network weights are served by this same static site.
const engines = {
  berserk: { factory: "Berserk", stem: "berserk-emscripten-simd128", data: "berserk-emscripten.data" },
  stormphrax: { factory: "Stormphrax", stem: "stormphrax-emscripten", data: "stormphrax-emscripten.data" },
};
let ready;
let queue = Promise.resolve();
async function initialize() {
  const id = new URL(self.location.href).searchParams.get("engine");
  const config = engines[id];
  if (!config) throw new Error("Unknown browser engine");
  const base = new URL(`engines/${id}/`, self.location.href);
  importScripts(new URL(config.stem + ".js", base).href);
  return self[config.factory]({
    locateFile: (file) => new URL(file.endsWith(".data") ? config.data : file, base).href,
    print: (line) => self.postMessage(String(line)),
    printErr: (line) => self.postMessage("info string " + String(line)),
    onAbort: (reason) => self.postMessage({ error: `Could not load ${config.factory}: ${reason}` }),
  });
}
self.onmessage = ({ data }) => {
  if (typeof data !== "string") return;
  ready ??= initialize();
  // Preserve UCI command order while the WASM and network are loading.
  queue = queue.then(async () => {
    const engine = await ready;
    engine.ccall("command", null, ["string"], [data]);
  }).catch((error) => self.postMessage({ error: String(error.message || error) }));
};
