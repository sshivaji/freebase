import { describe, expect, it } from "vitest";
import { mergeBookCounts } from "./book-counts";
const run = (rows: [bigint, number, number][]) => {
  const bytes = new Uint8Array(rows.length * 16), view = new DataView(bytes.buffer);
  rows.forEach(([key, move, count], i) => { view.setBigUint64(i * 16, key); view.setUint16(i * 16 + 8, move); view.setUint32(i * 16 + 12, count); });
  return new Blob([bytes]);
};
const read = async (blob: Blob) => {
  const view = new DataView(await blob.arrayBuffer());
  return Array.from({ length: view.byteLength / 16 }, (_, i) => [view.getBigUint64(i * 16), view.getUint16(i * 16 + 8), view.getUint16(i * 16 + 10), view.getUint32(i * 16 + 12)]);
};
describe("portable opening-book merge", () => {
  it("combines counts before filtering, sorts unsigned keys and scales weights together without overflow", async () => {
    const max = 0xffffffffffffffffn;
    const result = await mergeBookCounts([
      run([[1n, 1, 1], [1n, 2, 40000], [max, 1, 100000], [max, 2, 50000]]),
      run([[1n, 1, 2], [1n, 2, 40000], [2n, 1, 1], [max, 1, 100000], [max, 2, 50000]]),
    ], 3);
    expect(result.positions).toBe(2); expect(result.moves).toBe(4);
    expect(await read(result.blob)).toEqual([[1n, 1, 2, 0], [1n, 2, 65535, 0], [max, 1, 65535, 0], [max, 2, 32768, 0]]);
  });
  it("crosses read and output-buffer boundaries without dropping the last entry", async () => {
    const rows: [bigint, number, number][] = Array.from({ length: 18000 }, (_, i) => [BigInt(i + 1), 1, 1]);
    const result = await mergeBookCounts([run(rows.filter((_, i) => i % 2 === 0)), run(rows.filter((_, i) => i % 2))], 1);
    expect(result.positions).toBe(18000); expect(result.blob.size).toBe(18000 * 16);
    const actual = await read(result.blob);
    expect(actual.map((r) => r[0])).toEqual(rows.map((r) => r[0]));
    expect(actual.at(-1)).toEqual([18000n, 1, 1, 0]);
  });
});
