import { Chess } from "chess.js";
import { RANDOM } from "./polyglot-random";
export function polyglotKey(fen: string): bigint {
  const c = new Chess(fen);
  let key = 0n;
  for (const p of c.board().flat())
    if (p) {
      const index = "pnbrqk".indexOf(p.type) * 2 + (p.color === "w" ? 1 : 0);
      const square =
        (Number(p.square[1]) - 1) * 8 + p.square.charCodeAt(0) - 97;
      key ^= RANDOM[64 * index + square];
    }
  const f = fen.split(" ");
  for (const [i, right] of [..."KQkq"].entries())
    if (f[2].includes(right)) key ^= RANDOM[768 + i];
  if (f[3] !== "-") {
    const file = f[3].charCodeAt(0) - 97,
      rank = Number(f[3][1]) + (c.turn() === "w" ? -1 : 1);
    if (
      [file - 1, file + 1].some(
        (x) =>
          x >= 0 &&
          x < 8 &&
          c.get((String.fromCharCode(97 + x) + rank) as any)?.type === "p" &&
          c.get((String.fromCharCode(97 + x) + rank) as any)?.color ===
            c.turn(),
      )
    )
      key ^= RANDOM[772 + file];
  }
  if (c.turn() === "w") key ^= RANDOM[780];
  return key;
}
export interface BookMove {
  uci: string;
  san: string;
  weight: number;
  probability: number;
}
/** Binary-search a sorted Polyglot book through Blob slices, without loading it all. */
export async function lookupBook(file: File, fen: string): Promise<BookMove[]> {
  if (file.size % 16)
    throw new Error("Invalid Polyglot book: entries must be 16 bytes.");
  const key = polyglotKey(fen);
  let lo = 0,
    hi = file.size / 16;
  const entry = async (i: number) =>
    new DataView(await file.slice(i * 16, i * 16 + 16).arrayBuffer());
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const v = await entry(mid);
    if (v.getBigUint64(0) < key) lo = mid + 1;
    else hi = mid;
  }
  const result = new Map<string, BookMove>();
  const decoded = new Map<number, { uci: string; san: string } | null>();
  const c = new Chess(fen);
  // Books may contain thousands of repeated entries at a popular position.
  // Read a bounded block, and decode each distinct move only once.
  scan: for (let offset = lo * 16; offset < file.size; offset += 65536) {
    const v = new DataView(await file.slice(offset, offset + 65536).arrayBuffer());
    for (let at = 0; at < v.byteLength; at += 16) {
      if (v.getBigUint64(at) !== key) break scan;
      const raw = v.getUint16(at + 8),
        weight = v.getUint16(at + 10);
      if (decoded.has(raw)) {
        const known = decoded.get(raw);
        if (known) result.get(known.uci)!.weight += weight;
        continue;
      }
      decoded.set(raw, null);
      if ((raw >>> 12) > 4) continue;
      const sq = (s: number) =>
        String.fromCharCode(97 + (s % 8)) + (1 + Math.floor(s / 8));
      const from = sq((raw >> 6) & 63);
      let to = sq(raw & 63);
      const promotion = ["", "n", "b", "r", "q"][(raw >> 12) & 7] || "";
      if (c.get(from as any)?.type === "k") {
        if (from === "e1" && to === "h1") to = "g1";
        if (from === "e1" && to === "a1") to = "c1";
        if (from === "e8" && to === "h8") to = "g8";
        if (from === "e8" && to === "a8") to = "c8";
      }
      try {
        const m = c.move({ from, to, promotion });
        c.undo();
        const uci = from + to + promotion;
        decoded.set(raw, { uci, san: m.san });
        const existing = result.get(uci);
        if (existing) existing.weight += weight;
        else result.set(uci, {
          uci,
          san: m.san,
          weight,
          probability: 0,
        });
      } catch {
        /* Ignore entries for other variants or illegal moves. */
      }
    }
  }
  const total = [...result.values()].reduce((s, m) => s + m.weight, 0);
  return [...result.values()]
    .map((m) => ({ ...m, probability: total ? m.weight / total : 0 }))
    .sort((a, b) => b.weight - a.weight);
}
