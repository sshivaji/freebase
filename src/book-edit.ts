import { Chess } from "chess.js";
import { polyglotKey } from "./polyglot";

export interface BookEntry { key: bigint; move: number; weight: number; learn: number }
export interface BookChange { uci: string; weight: number | null }
export interface BookEditProgress { completed: number; total: number }
export interface BookEditResult { blob: Blob; positions: number; moves: number }

/** Polyglot requires unsigned position-key ordering, but not move ordering. */
async function* positions(blob: Blob, advance: (bytes: number) => void) {
  if (!blob.size || blob.size % 16) throw new Error("Invalid Polyglot book: entries must be 16 bytes.");
  let current: bigint | undefined, group: BookEntry[] = [];
  for (let offset = 0; offset < blob.size; offset += 65536) {
    const view = new DataView(await blob.slice(offset, offset + 65536).arrayBuffer());
    for (let at = 0; at < view.byteLength; at += 16) {
      const key = view.getBigUint64(at), move = view.getUint16(at + 8);
      if (current !== undefined && key < current) throw new Error("This Polyglot book is not sorted by position. No copy was saved.");
      if ((move >>> 12) > 4 || ((move >>> 6) & 63) === (move & 63)) throw new Error("Invalid move encoding in the Polyglot book. No copy was saved.");
      if (key !== current && group.length) { yield { key: current!, entries: group }; group = []; }
      current = key;
      group.push({ key, move, weight: view.getUint16(at + 10), learn: view.getUint32(at + 12) });
      if (group.length > 65536) throw new Error("Too many entries for one book position. No copy was saved.");
    }
    advance(view.byteLength);
  }
  if (group.length) yield { key: current!, entries: group };
}

class Writer {
  parts: BlobPart[] = [];
  bytes = new Uint8Array(65536);
  view = new DataView(this.bytes.buffer);
  used = 0; moves = 0; positions = 0; key: bigint | undefined;
  add(entry: BookEntry) {
    if (this.used === this.bytes.length) { this.parts.push(this.bytes); this.bytes = new Uint8Array(65536); this.view = new DataView(this.bytes.buffer); this.used = 0; }
    if (entry.key !== this.key) { this.key = entry.key; this.positions++; }
    this.view.setBigUint64(this.used, entry.key); this.view.setUint16(this.used + 8, entry.move);
    this.view.setUint16(this.used + 10, entry.weight); this.view.setUint32(this.used + 12, entry.learn);
    this.used += 16; this.moves++;
  }
  finish(): BookEditResult {
    if (!this.moves) throw new Error("A book needs at least one move. Keep a move with weight zero to disable it.");
    if (this.used) this.parts.push(this.bytes.slice(0, this.used));
    return { blob: new Blob(this.parts, { type: "application/octet-stream" }), positions: this.positions, moves: this.moves };
  }
}

export function encodeBookMove(fen: string, uci: string): number {
  const board = new Chess(fen);
  if (!/^[a-h][1-8][a-h][1-8][nbrq]?$/.test(uci)) throw new Error("Choose a legal move for this position.");
  const move = board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (!move || move.lan !== uci) throw new Error("Choose a legal move for this position, including the promotion piece.");
  const square = (s: string) => (Number(s[1]) - 1) * 8 + s.charCodeAt(0) - 97;
  const to = move.flags.includes("k") ? "h" + move.from[1] : move.flags.includes("q") ? "a" + move.from[1] : move.to;
  return square(to) | (square(move.from) << 6) | ((move.promotion ? "nbrq".indexOf(move.promotion) + 1 : 0) << 12);
}

/** Copy a book, changing only explicitly selected entries at one position. */
export async function editBookPosition(blob: Blob, fen: string, changes: BookChange[], progress?: (p: BookEditProgress) => void): Promise<BookEditResult> {
  const key = polyglotKey(fen), replacements = new Map<number, number | null>();
  for (const change of changes) {
    if (change.weight !== null && (!Number.isInteger(change.weight) || change.weight < 0 || change.weight > 65535)) throw new Error("Book weights must be whole numbers from 0 to 65,535.");
    const move = encodeBookMove(fen, change.uci);
    if (replacements.has(move)) throw new Error("A move can only appear once in the changes.");
    replacements.set(move, change.weight);
  }
  if (!replacements.size) throw new Error("Change or add a move before saving a copy.");
  const out = new Writer(); let inserted = false, completed = 0;
  const insert = (existing: BookEntry[] = []) => {
    const entries = existing.filter((e) => !replacements.has(e.move));
    for (const [move, weight] of replacements) if (weight !== null) {
      const old = existing.filter((e) => e.move === move);
      entries.push({ key, move, weight, learn: old.length === 1 && old[0].weight === weight ? old[0].learn : 0 });
    }
    entries.sort((a, b) => a.move - b.move).forEach((e) => out.add(e)); inserted = true;
  };
  for await (const position of positions(blob, (n) => { completed += n; progress?.({ completed, total: blob.size }); })) {
    if (!inserted && position.key > key) insert();
    if (position.key === key) insert(position.entries); else position.entries.forEach((e) => out.add(e));
  }
  if (!inserted) insert();
  return out.finish();
}

/** Merge streams without loading all entries. Duplicate move weights add; when
 * needed, scale the entire position together. Engine-specific learning resets. */
export async function mergeBooks(blobs: Blob[], progress?: (p: BookEditProgress) => void): Promise<BookEditResult> {
  if (blobs.length < 2 || blobs.length > 32) throw new Error("Choose between 2 and 32 Polyglot books to combine.");
  const total = blobs.reduce((sum, b) => sum + b.size, 0); let completed = 0;
  const readers = blobs.map((blob) => positions(blob, (n) => { completed += n; progress?.({ completed, total }); }));
  const heads = await Promise.all(readers.map((r) => r.next())), out = new Writer();
  while (heads.some((h) => !h.done)) {
    const key = heads.reduce<bigint | undefined>((min, h) => h.done ? min : min === undefined || h.value.key < min ? h.value.key : min, undefined)!;
    const counts = new Map<number, number>();
    for (let i = 0; i < heads.length; i++) {
      const head = heads[i];
      if (head.done || head.value.key !== key) continue;
      for (const entry of head.value.entries) counts.set(entry.move, (counts.get(entry.move) || 0) + entry.weight);
      heads[i] = await readers[i].next();
    }
    const scale = Math.max(1, Math.max(...counts.values()) / 65535);
    for (const [move, weight] of [...counts].sort(([a], [b]) => a - b)) out.add({ key, move, weight: weight ? Math.max(1, Math.round(weight / scale)) : 0, learn: 0 });
  }
  return out.finish();
}
