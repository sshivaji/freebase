// Freebase's UCI bridge to Reckless's upstream wasm-bindgen API.
// Single-thread SIMD; no shared memory or cross-origin isolation required.
// Corresponding engine source and licenses: engines/reckless/.
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const assets = new URL("engines/reckless/", import.meta.url);
let engine, multiPV = 1, queue = Promise.resolve(), failed = false;
const output = (line) => postMessage(String(line));

async function initialize() {
  if (engine) return;
  const parts = await Promise.all([0, 1, 2, 3].map(async (part) => {
    const response = await fetch(new URL(`reckless-a6fa482c.wasm.part${part}`, assets));
    if (!response.ok) throw new Error(`Unable to download Reckless (${response.status}). Reload and try again.`);
    return new Uint8Array(await response.arrayBuffer());
  }));
  const bytes = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  const bindings = await import(new URL("reckless-a6fa482c.js", assets).href);
  await bindings.default({ module_or_path: bytes });
  engine = new bindings.Engine();
  engine.set_threads(1);
}

function position(command) {
  const [position, moves = ""] = command.slice(9).split(" moves ");
  const fen = position === "startpos" ? START : position.startsWith("fen ") ? position.slice(4) : "";
  if (!fen || fen.split(/\s+/).length !== 6) throw new Error("Invalid Reckless position");
  engine.set_position(fen);
  // Preserve the complete legal move history for repetitions, not just the
  // last FEN. BrowserEngine supplies validated FENs and UCI moves.
  for (const move of moves.trim().split(/\s+/).filter(Boolean)) {
    const before = engine.fen();
    engine.make_move(move);
    if (engine.fen() === before) throw new Error(`Reckless rejected move ${move}`);
  }
}

async function command(raw) {
  const line = String(raw).trim();
  if (line === "uci") {
    // Complete the expensive initial download within BrowserEngine's startup
    // timeout, before the shorter readyok timeout begins.
    await initialize();
    output("id name Reckless 0.10.0-dev a6fa482c");
    output("id author codedeliveryservice");
    output("option name MultiPV type spin default 1 min 1 max 10");
    output("uciok");
  } else if (line === "isready") {
    await initialize();
    output("readyok");
  } else if (line === "ucinewgame") {
    await initialize();
    engine.reset();
    engine.set_position(START);
  } else if (line.startsWith("setoption ")) {
    const match = line.match(/^setoption name MultiPV value (\d+)$/);
    if (match) multiPV = Math.max(1, Math.min(10, Number(match[1])));
  } else if (line.startsWith("position ")) {
    await initialize();
    position(line);
  } else if (line === "go" || line.startsWith("go ")) {
    await initialize();
    const value = (key) => Number(line.match(new RegExp(`\\b${key} (\\d+)`))?.[1] || 0);
    const depth = value("depth"), nodes = value("nodes"), time = value("movetime");
    // Scores and MultiPV are emitted by Reckless itself, in side-to-move
    // perspective. BrowserEngine converts them to White's perspective once.
    if (time) engine.go_movetime(time, multiPV, output);
    else if (depth || nodes) engine.go_uci(depth, nodes, multiPV, output);
    else engine.go_movetime(1000, multiPV, output);
    engine.take_output(); // callbacks already sent it; don't accumulate a game review's logs
    output(`bestmove ${engine.last_bestmove()}`);
  } else if (line === "quit") {
    engine?.free();
    close();
  }
  // A synchronous WASM search blocks this worker's event loop. The app stops
  // it by terminating the worker, including during download/initialization.
}

self.onmessage = ({ data }) => {
  queue = queue.then(() => { if (!failed) return command(data); }).catch((error) => {
    failed = true;
    postMessage({ error: `Reckless: ${error instanceof Error ? error.message : String(error)}` });
  });
};
