import { Chess } from "chess.js";
import { blankGame, playMove, serializeGame, type GameTree } from "./model";
import { mixedText } from "./pgn-stream";

// Independent implementation of PGN specification section 16.2. Unknown
// operations are retained in the EPD header, never executed as commands.
function operations(text: string): Map<string, string[]> {
  const result = new Map<string, string[]>();
  let start = 0, quoted = false, escape = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (escape) { escape = false; continue; }
    if (char === "\\" && quoted) { escape = true; continue; }
    if (char === '"') { quoted = !quoted; continue; }
    if (char !== ";" || quoted) continue;
    const raw = text.slice(start, i).trim();
    start = i + 1;
    if (!raw) continue;
    const match = raw.match(/^([a-zA-Z][a-zA-Z0-9_]{0,14})(?:\s+([\s\S]*))?$/);
    if (!match) throw new Error("Invalid EPD operation");
    if (result.has(match[1])) throw new Error(`Duplicate EPD operation: ${match[1]}`);
    const values: string[] = [], input = match[2] || "";
    let offset = 0;
    while (offset < input.length) {
      const token = input.slice(offset).match(/^\s*("(?:\\.|[^"\\])*"|[^\s"]+)(?=\s|$)/);
      if (!token) throw new Error(`Invalid operand for ${match[1]}`);
      const value = token[1];
      values.push(value.startsWith('"') ? value.slice(1, -1).replace(/\\([\\"])/g, "$1") : value);
      offset += token[0].length;
    }
    result.set(match[1], values);
  }
  if (quoted || text.slice(start).trim()) throw new Error("Unclosed EPD string or missing semicolon");
  return result;
}

export function parseEpd(line: string, label = "EPD position"): GameTree {
  const text = line.trim().replace(/^\uFEFF/, "");
  const match = text.match(/^(\S+\s+[wb]\s+\S+\s+\S+)(?:\s+([\s\S]*))?$/);
  if (!match) throw new Error("Expected piece placement, side, castling and en passant fields");
  const ops = operations(match[2] || "");
  const integer = (name: string, fallback: number, min: number, max = 1000000000) => {
    const args = ops.get(name);
    if (!args) return fallback;
    const n = Number(args[0]);
    if (args.length !== 1 || !/^[+-]?\d+$/.test(args[0]) || !Number.isSafeInteger(n) || n < min || n > max)
      throw new Error(`Invalid ${name} value`);
    return n;
  };
  const fen = `${match[1].replace(/\s+/g, " ")} ${integer("hmvc", 0, 0)} ${integer("fmvn", 1, 1)}`;
  const tree = blankGame(fen), board = new Chess(fen), fields = fen.split(" ");
  const previousSide = new Chess([fields[0], fields[1] === "w" ? "b" : "w", fields[2], "-", fields[4], fields[5]].join(" "));
  if (previousSide.isCheck()) throw new Error("The side that just moved is in check");
  tree.headers.Event = ops.get("id")?.[0] || label;
  tree.headers.Date = "????.??.??";
  tree.headers.EPD = text;
  if (ops.get("eco")?.[0]) tree.headers.ECO = ops.get("eco")![0];
  const notes: string[] = [];
  for (let i = 0; i < 10; i++) {
    const value = ops.get(`c${i}`)?.join(" ");
    if (value) notes.push(value);
  }
  if (ops.has("ce")) {
    const cp = integer("ce", 0, -32766, 32766), sign = (board.turn() === "w" ? 1 : -1);
    const value = Math.abs(cp) > 32000
      ? `#${Math.sign(cp) * sign * Math.ceil((32767 - Math.abs(cp)) / 2)}`
      : (cp * sign / 100).toFixed(2);
    notes.push(`EPD evaluation (White): ${value}. [%eval ${value}]`);
  }
  const legal = (move: string) => {
    try { return new Chess(fen).move(move).san; }
    catch { throw new Error(`Illegal EPD move from this position: ${move}`); }
  };
  const pv = ops.get("pv") || [];
  let at = 0;
  for (const move of pv) {
    try { at = playMove(tree, at, move); }
    catch { throw new Error(`Illegal move in EPD continuation: ${move}`); }
  }
  for (const name of ["pm", "sm"]) {
    const moves = ops.get(name);
    if (!moves) continue;
    if (moves.length !== 1) throw new Error(`Expected one ${name} move`);
    const san = legal(moves[0]);
    if (name === "pm" && pv.length && tree.nodes[1].san !== san) throw new Error("Predicted move and variation disagree");
    playMove(tree, 0, san);
  }
  for (const name of ["bm", "am"]) {
    const moves = ops.get(name)?.map(legal);
    if (!moves?.length) continue;
    notes.push(`${name === "bm" ? "Best moves" : "Avoid"} (EPD): ${moves.join(", ")}.`);
    if (name === "bm") for (const move of moves) playMove(tree, 0, move);
  }
  tree.nodes[0].comment = notes.join("\n");
  return tree;
}

/** Export the displayed position and its main continuation, not stale imported opcodes. */
export function positionEpd(tree: GameTree, current: number): string {
  const fields = tree.nodes[current].fen.split(" ");
  const quote = (value: string) => `"${value.replace(/[\r\n]/g, " ").replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
  const ops = [`fmvn ${fields[5]}`, `hmvc ${fields[4]}`, `id ${quote(tree.headers.Event || "Position")}`];
  const moves: string[] = [];
  let at = current;
  while (tree.nodes[at].children.length && moves.length < 512) {
    at = tree.nodes[at].children[0];
    if (tree.nodes[at].san === "--") break;
    moves.push(tree.nodes[at].san);
  }
  if (moves.length) ops.push(`pv ${moves.join(" ")}`);
  return `${fields.slice(0, 4).join(" ")} ${ops.join("; ")};\n`;
}

export interface EpdRecord { line: number; raw: string; pgn?: string; error?: string }
/** One record per physical line; preserves decoding across arbitrary byte chunks. */
export class EpdByteStream {
  private pending: number[] = [];
  private line = 0;
  private overflow = false;
  push(bytes = new Uint8Array(), final = false): EpdRecord[] {
    const records: EpdRecord[] = [];
    const flush = () => {
      this.line++;
      const raw = mixedText(Uint8Array.from(this.pending)).replace(/^\uFEFF/, "").trim();
      this.pending = [];
      if (this.overflow) { records.push({ line: this.line, raw, error: "EPD record exceeds 64 KiB" }); this.overflow = false; return; }
      if (!raw || raw.startsWith("#") || raw.startsWith("%")) return;
      try { records.push({ line: this.line, raw, pgn: serializeGame(parseEpd(raw, `EPD position ${this.line}`)) }); }
      catch (e) { records.push({ line: this.line, raw, error: e instanceof Error ? e.message : String(e) }); }
    };
    for (const byte of bytes) {
      if (byte === 10) flush();
      else if (this.pending.length < 65536) this.pending.push(byte);
      else this.overflow = true;
    }
    if (final && (this.pending.length || this.overflow)) flush();
    return records;
  }
}
