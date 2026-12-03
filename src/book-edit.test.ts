import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { editBookPosition, mergeBooks, encodeBookMove, type BookEntry } from "./book-edit";
import { polyglotKey, lookupBook } from "./polyglot";
const start = new Chess().fen();
const file = (entries: BookEntry[]) => {
  const bytes = new Uint8Array(entries.length * 16), view = new DataView(bytes.buffer);
  entries.forEach((e, i) => { view.setBigUint64(i * 16, e.key); view.setUint16(i * 16 + 8, e.move); view.setUint16(i * 16 + 10, e.weight); view.setUint32(i * 16 + 12, e.learn); });
  return new File([bytes], "test.bin");
};
const entry = (fen: string, uci: string, weight = 1, learn = 73): BookEntry => ({ key: polyglotKey(fen), move: encodeBookMove(fen, uci), weight, learn });
const read = async (blob: Blob) => {
  const view = new DataView(await blob.arrayBuffer());
  return Array.from({ length: blob.size / 16 }, (_, i) => ({ key: view.getBigUint64(i * 16), move: view.getUint16(i * 16 + 8), weight: view.getUint16(i * 16 + 10), learn: view.getUint32(i * 16 + 12) }));
};
describe("local Polyglot editing", () => {
  it("edits only the target position, preserves untouched learning, and adds/removes/disables legal moves", async () => {
    const board = new Chess(); board.move("e4"); const after = board.fen();
    const original = [entry(start, "e2e4", 10), entry(start, "d2d4", 5), entry(after, "e7e5", 8)].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    const source = file(original), result = await editBookPosition(source, start, [{ uci: "e2e4", weight: 0 }, { uci: "d2d4", weight: null }, { uci: "g1f3", weight: 65535 }]);
    expect(await read(source)).toEqual(original);
    const saved = await read(result.blob);
    expect(saved.find((e) => e.key === polyglotKey(after))).toEqual(entry(after, "e7e5", 8));
    expect(saved.filter((e) => e.key === polyglotKey(start)).map((e) => [e.weight, e.learn]).sort((a, b) => a[0] - b[0])).toEqual([[0, 0], [65535, 0]]);
    expect(result.positions).toBe(2); expect(result.moves).toBe(3);
    const moves = await lookupBook(new File([result.blob], "copy.bin"), start);
    expect(moves.map((m) => [m.san, m.probability])).toEqual([["Nf3", 1], ["e4", 0]]);
  });
  it("inserts absent positions before, between and after existing keys", async () => {
    const key = polyglotKey(start);
    for (const keys of [[key - 1n], [key + 1n], [key - 1n, key + 1n]]) {
      const original = keys.map((k) => ({ ...entry(start, "d2d4"), key: k }));
      const result = await editBookPosition(file(original), start, [{ uci: "e2e4", weight: 7 }]);
      expect((await read(result.blob)).map((e) => e.key)).toEqual([...keys, key].sort((a, b) => a < b ? -1 : 1));
    }
  });
  it("round-trips castling, en passant, Black moves and underpromotion using Polyglot encoding", async () => {
    for (const [fen, uci, san] of [
      ["r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", "e1g1", "O-O"],
      ["r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1", "e8c8", "O-O-O"],
      ["7k/8/8/3pP3/8/8/8/K7 w - d6 0 1", "e5d6", "exd6"],
      ["8/8/8/8/8/7k/p7/7K b - - 0 80", "a2a1n", "a1=N"],
    ]) {
      const output = await editBookPosition(file([entry(fen, uci)]), fen, [{ uci, weight: 4 }]);
      expect(await lookupBook(new File([output.blob], "special.bin"), fen)).toMatchObject([{ uci, san, weight: 4 }]);
    }
  });
  it("merges unsigned keys and unordered moves, combines duplicates, scales jointly and resets learning", async () => {
    const a = entry(start, "e2e4", 40000), b = entry(start, "d2d4", 10000), zero = entry(start, "g1f3", 0);
    const result = await mergeBooks([file([a, b, zero]), file([b, a, { ...a, key: 0xffffffffffffffffn }])]);
    const rows = await read(result.blob);
    expect(rows.map((e) => e.learn)).toEqual([0, 0, 0, 0]);
    expect(rows.find((e) => e.key === a.key && e.move === a.move)?.weight).toBe(65535);
    expect(rows.find((e) => e.key === a.key && e.move === b.move)?.weight).toBe(16384);
    expect(rows.find((e) => e.move === zero.move)?.weight).toBe(0);
    expect(rows.at(-1)?.key).toBe(0xffffffffffffffffn);
  });
  it("keeps read/output boundaries and rejects invalid input without producing a partial book", async () => {
    const e = entry(start, "e2e4"), entries = Array.from({ length: 10000 }, (_, i) => ({ ...e, key: BigInt(i) }));
    const source = file(entries);
    const merged = await mergeBooks([source, file([{ ...e, key: 9999n }])]);
    expect(merged.positions).toBe(10000); expect(merged.moves).toBe(10000);
    expect((await read(merged.blob)).at(-1)?.weight).toBe(2);
    await expect(mergeBooks([file([{ ...e, key: 2n }, { ...e, key: 1n }]), source])).rejects.toThrow("not sorted");
    await expect(editBookPosition(source, start, [{ uci: "e2e5", weight: 1 }])).rejects.toThrow();
    await expect(editBookPosition(source, start, [{ uci: "e2e4", weight: 65536 }])).rejects.toThrow("whole numbers");
    await expect(editBookPosition(file([e]), start, [{ uci: "e2e4", weight: null }])).rejects.toThrow("at least one move");
    await expect(mergeBooks([source, new Blob(["bad"])] )).rejects.toThrow("16 bytes");
  });
  it("looks up repeated opening moves across chunks with bounded reads and no duplicate rows", async () => {
    const a = entry(start, "e2e4", 50000), b = entry(start, "d2d4", 25000);
    const source = file([...Array.from({ length: 13000 }, (_, i) => i % 2 ? a : b), { ...a, key: a.key + 1n }]);
    let slices = 0; const slice = source.slice.bind(source);
    source.slice = (...args) => { slices++; return slice(...args); };
    expect(await lookupBook(source, start)).toMatchObject([{ san: "e4", weight: 325000000, probability: 2 / 3 }, { san: "d4", weight: 162500000, probability: 1 / 3 }]);
    expect(slices).toBeLessThan(25);
  });
});
