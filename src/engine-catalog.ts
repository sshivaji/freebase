export const ENGINES = {
  lite: {
    name: "Stockfish 18 Lite", size: "7 MB", worker: "engines/stockfish-18-lite-single.js",
    skill: true, synchronous: false, moduleWorker: false, adjustableHash: true,
    description: "Small download. A good default for everyday analysis.",
    source: "engines/stockfish-source/index.html",
  },
  full: {
    name: "Stockfish 18", size: "108 MB", worker: "engines/stockfish-18-single.js",
    skill: true, synchronous: false, moduleWorker: false, adjustableHash: true,
    description: "Stockfish’s full neural network for deeper analysis.",
    source: "engines/stockfish-source/index.html",
  },
  berserk: {
    name: "Berserk 14", size: "25 MB", worker: "engine-worker.js?engine=berserk",
    skill: false, synchronous: true, moduleWorker: false, adjustableHash: true,
    description: "An independent engine with its own neural evaluation. Useful for a second opinion.",
    source: "engines/berserk/berserk-emscripten-single-thread-corresponding-source.tar.gz",
  },
  stormphrax: {
    name: "Stormphrax 8", size: "57 MB", worker: "engine-worker.js?engine=stormphrax",
    skill: false, synchronous: true, moduleWorker: false, adjustableHash: true,
    description: "An independent engine with a separately trained neural network. Useful for comparing candidate moves.",
    source: "engines/stormphrax/stormphrax-emscripten-single-thread-corresponding-source.tar.gz",
  },
  reckless: {
    name: "Reckless 0.10 dev", size: "64 MB", worker: "reckless-worker.js",
    skill: false, synchronous: true, moduleWorker: true, adjustableHash: false,
    description: "Rust engine with its own neural evaluation. This browser build uses a fixed 16 MB hash table and plays at full strength.",
    source: "engines/reckless/reckless-corresponding-source.tar.gz",
  },
} as const;
export type EngineMode = keyof typeof ENGINES;
export const engineName = (mode: EngineMode) => ENGINES[mode].name;
export function savedEngine(): EngineMode {
  try {
    const value = localStorage.getItem("freebase.engine");
    if (value && Object.hasOwn(ENGINES, value)) return value as EngineMode;
  } catch { /* Storage can be disabled. */ }
  return "lite";
}
