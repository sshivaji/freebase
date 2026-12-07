import { Chess } from "chess.js";
import { type GameTree, pathTo, chessAt } from "./model";
import { ENGINES, type EngineMode } from "./engine-catalog";
import { checkedParameters, type EngineParameters } from "./engine-options";
export { ENGINES, engineName, type EngineMode } from "./engine-catalog";

export type Score = { type: "cp" | "mate"; value: number };
export interface EngineLine {
  depth: number;
  multipv: number;
  score: Score;
  pv: string[];
  nodes: number;
  nps: number;
  bound?: string;
  /** Engine W/D/L in per-mille units, always White's perspective. */
  wdl?: [number, number, number];
}
export interface UciOption {
  name: string;
  type: string;
  default?: string;
  min?: number;
  max?: number;
  choices: string[];
}
export function parseOption(line: string): UciOption | null {
  const m = line.match(/^option name (.+?) type (\w+)(.*)$/);
  if (!m) return null;
  const field = (name: string) =>
    m[3].match(
      new RegExp(` ${name} (.*?)(?= (?:default|min|max|var) |$)`),
    )?.[1];
  return {
    name: m[1],
    type: m[2],
    default: field("default"),
    min: field("min") !== undefined ? Number(field("min")) : undefined,
    max: field("max") !== undefined ? Number(field("max")) : undefined,
    choices: [...m[3].matchAll(/ var (.*?)(?= var |$)/g)].map((m) => m[1]),
  };
}
export function parseInfo(line: string, turn: "w" | "b"): EngineLine | null {
  const score = line.match(/\bscore (cp|mate) (-?\d+)/);
  const pv = line.match(/\bpv (.+)$/);
  const wdl = line.match(/\bwdl (\d+) (\d+) (\d+)/);
  if (!line.startsWith("info ") || !score || !pv) return null;
  const number = (name: string, fallback = 0) =>
    Number(line.match(new RegExp(`\\b${name} (\\d+)`))?.[1] || fallback);
  return {
    depth: number("depth"),
    multipv: number("multipv", 1),
    score: {
      type: score[1] as "cp" | "mate",
      value: Number(score[2]) * (turn === "w" ? 1 : -1),
    },
    pv: pv[1].trim().split(/\s+/),
    nodes: number("nodes"),
    nps: number("nps"),
    ...(wdl ? { wdl: (turn === "w" ? wdl.slice(1, 4).map(Number) : wdl.slice(1, 4).map(Number).reverse()) as [number, number, number] } : {}),
    bound: line.includes("lowerbound")
      ? (turn === "w" ? "lower" : "upper")
      : line.includes("upperbound")
        ? (turn === "w" ? "upper" : "lower")
        : undefined,
  };
}
export function scoreText(score?: Score): string {
  if (!score) return "—";
  if (score.type === "mate")
    return `${score.value < 0 || Object.is(score.value, -0) ? "−" : "+"}M${Math.abs(score.value)}`;
  return `${score.value >= 0 ? "+" : ""}${(score.value / 100).toFixed(2)}`;
}
export function pvSan(
  fen: string,
  pv: string[],
): { uci: string; label: string; fen: string }[] {
  const c = new Chess(fen);
  const result: { uci: string; label: string; fen: string }[] = [];
  for (const uci of pv) {
    const moveNumber = c.fen().split(" ")[5];
    try {
      const m = c.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4],
      });
      result.push({
        uci,
        label: m.color === "w" ? `${moveNumber}. ${m.san}`
          : result.length === 0 ? `${moveNumber}… ${m.san}` : m.san,
        fen: c.fen(),
      });
    } catch {
      break;
    }
  }
  return result;
}
export function uciPosition(tree: GameTree, node: number): string {
  const path = pathTo(tree, node);
  let pass = -1;
  path.forEach((n, i) => {
    if (n.san === "--") pass = i;
  });
  // A book's hypothetical pass is not a legal UCI move. Start from its
  // resulting diagram, retaining the real continuation after that diagram.
  const fen = pass < 0 ? tree.nodes[0].fen : path[pass].fen;
  const moves = path.slice(pass + 1).map((n) => n.uci);
  return `position fen ${fen}${moves.length ? " moves " + moves.join(" ") : ""}`;
}
export class BrowserEngine {
  readonly options: UciOption[] = [];
  private worker: Worker;
  private listeners = new Set<(line: string) => void>();
  private failures = new Set<(e: Error) => void>();
  private ready: Promise<void>;
  private closed = false;
  private searching = false;
  private failure: Error | null = null;
  private parameters: EngineParameters = {};
  private bestMove: string | null = null;
  constructor(
    readonly mode: EngineMode = "lite",
    log?: (line: string) => void,
  ) {
    this.worker = new Worker(import.meta.env.BASE_URL + ENGINES[mode].worker, {
      type: ENGINES[mode].moduleWorker ? "module" : "classic",
    });
    this.worker.onmessage = (e) => {
      if (e.data?.error) {
        this.fail(new Error(String(e.data.error)));
        return;
      }
      for (const line of String(e.data).split("\n")) {
        log?.(line);
        const option = parseOption(line);
        if (option) this.options.push(option);
        for (const listener of this.listeners) listener(line);
      }
    };
    this.worker.onerror = (e) => {
      const error = new Error(e.message || "Unable to load browser engine");
      this.fail(error);
    };
    this.ready = this.waitFor("uciok", 60000).then(async () => {
      const ready = this.waitFor("readyok", 15000);
      this.send("isready");
      await ready;
    });
    // Consume startup rejection even if the user closes before issuing a search.
    this.ready.catch(() => {});
    this.send("uci");
  }
  private send(line: string) {
    if (this.failure) throw this.failure;
    if (this.closed) throw new Error("Engine stopped");
    this.worker.postMessage(line);
  }
  private waitFor(prefix: string, timeout: number): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    if (this.closed) return Promise.reject(new Error("Engine stopped"));
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.listeners.delete(listener);
        this.failures.delete(fail);
      };
      const fail = (e: Error) => {
        cleanup();
        reject(e);
      };
      const listener = (line: string) => {
        if (line.startsWith(prefix)) {
          cleanup();
          resolve();
        }
      };
      const timer = setTimeout(
        () => this.fail(new Error(`Engine timed out waiting for ${prefix}`)),
        timeout,
      );
      this.listeners.add(listener);
      this.failures.add(fail);
    });
  }
  private fail(error: Error) {
    this.failure = error;
    this.worker.terminate();
    for (const fail of [...this.failures]) fail(error);
  }
  async describe(): Promise<UciOption[]> {
    await this.ready;
    return structuredClone(this.options);
  }
  async search(
    tree: GameTree,
    node: number,
    config: {
      depth?: number;
      time?: number;
      lines?: number;
      hash?: number;
      skill?: number;
      parameters?: EngineParameters;
    },
    onInfo?: (line: EngineLine) => void,
  ): Promise<EngineLine[]> {
    const position = chessAt(tree, node);
    if (position.isCheckmate() || position.isDraw()) {
      this.bestMove = null;
      const line: EngineLine = {
        depth: 0,
        multipv: 1,
        score: position.isCheckmate()
          ? { type: "mate", value: position.turn() === "w" ? -0 : 0 }
          : { type: "cp", value: 0 },
        pv: [],
        nodes: 0,
        nps: 0,
      };
      onInfo?.(line);
      return [line];
    }
    await this.ready;
    if (this.closed) throw new Error("Engine stopped");
    if (this.searching) throw new Error("An engine search is already running");
    this.bestMove = null;
    this.searching = true;
    const set = (name: string, value: number) => {
      const option = this.options.find((o) => o.name === name);
      if (option)
        this.send(
          `setoption name ${name} value ${Math.max(option.min ?? value, Math.min(option.max ?? value, value))}`,
        );
    };
    const info = new Map<number, EngineLine>();
    const turn = new Chess(tree.nodes[node].fen).turn();
    const listener = (line: string) => {
      const best = line.match(/^bestmove ([a-h][1-8][a-h][1-8][qrbn]?)(?:\s|$)/);
      if (best) this.bestMove = best[1];
      const parsed = parseInfo(line, turn);
      if (parsed) {
        info.set(parsed.multipv, parsed);
        onInfo?.(parsed);
      }
    };
    try {
      const parameters = checkedParameters(this.options, config.parameters || {});
      // Reused engines must restore defaults when a later search removes an override.
      for (const name of Object.keys(this.parameters)) {
        if (!(name in parameters)) {
          const fallback = this.options.find((option) => option.name === name)?.default;
          if (fallback !== undefined) this.send(`setoption name ${name} value ${fallback}`);
        }
      }
      for (const [name, value] of Object.entries(parameters)) this.send(`setoption name ${name} value ${value}`);
      this.parameters = parameters;
      set("Hash", config.hash || 32);
      set("MultiPV", config.lines || 1);
      set("Skill Level", config.skill ?? 20);
      const wait = this.waitFor("readyok", 10000);
      this.send("isready");
      await wait;
      this.send(uciPosition(tree, node));
      this.listeners.add(listener);
      const finished = this.waitFor(
        "bestmove",
        Math.max(120000, (config.time || 0) + 30000),
      );
      this.send(
        `go ${config.time ? `movetime ${config.time}` : `depth ${config.depth || 18}`}`,
      );
      await finished;
      return [...info.values()].sort((a, b) => a.multipv - b.multipv);
    } finally {
      this.listeners.delete(listener);
      this.searching = false;
    }
  }
  /** UCI bestmove is authoritative: weakened engines may deliberately choose
   * a different move from their strongest analysis PV. */
  async play(tree: GameTree, node: number, config: Parameters<BrowserEngine["search"]>[2]): Promise<string> {
    await this.search(tree, node, config);
    const move = this.bestMove;
    if (!move) throw new Error("The engine did not return a move. Pause and retry the game.");
    const board = chessAt(tree, node);
    board.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
    return move;
  }
  stop() {
    // These ports search synchronously inside a worker: terminating is the
    // only immediate cancellation. UI changes already recreate the worker.
    if (ENGINES[this.mode].synchronous) this.close();
    else if (!this.closed) this.send("stop");
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.worker.terminate();
    for (const fail of [...this.failures]) fail(new Error("Engine stopped"));
    this.listeners.clear();
  }
}
