/** Merge sorted native count runs with bounded input buffers; emit standard Polyglot. */
export async function mergeBookCounts(runs: Blob[], minGames: number, progress?: (positions: number) => void) {
  class Reader {
    offset = 0;
    view = new DataView(new ArrayBuffer(0));
    index = 0;
    key = 0n;
    move = 0;
    count = 0;
    constructor(readonly blob: Blob) {}
    async next() {
      if (this.index >= this.view.byteLength) {
        if (this.offset >= this.blob.size) return false;
        this.view = new DataView(await this.blob.slice(this.offset, this.offset + 65536).arrayBuffer());
        this.offset += this.view.byteLength; this.index = 0;
      }
      if (this.view.byteLength - this.index < 16) throw new Error("Invalid book-count block");
      this.key = this.view.getBigUint64(this.index); this.move = this.view.getUint16(this.index + 8); this.count = this.view.getUint32(this.index + 12);
      this.index += 16;
      return true;
    }
  }
  const less = (a: Reader, b: Reader) => a.key < b.key || (a.key === b.key && a.move < b.move);
  const heap: Reader[] = [];
  const push = (r: Reader) => {
    let at = heap.length; heap.push(r);
    while (at > 0) { const p = (at - 1) >>> 1; if (!less(r, heap[p])) break; heap[at] = heap[p]; at = p; } heap[at] = r;
  };
  const pop = () => {
    const first = heap[0], last = heap.pop()!;
    if (heap.length) {
      let at = 0;
      while (at * 2 + 1 < heap.length) {
        let child = at * 2 + 1;
        if (child + 1 < heap.length && less(heap[child + 1], heap[child])) child++;
        if (!less(heap[child], last)) break;
        heap[at] = heap[child]; at = child;
      }
      heap[at] = last;
    }
    return first;
  };
  for (const blob of runs) { const r = new Reader(blob); if (await r.next()) push(r); }
  const parts: BlobPart[] = [];
  let bytes = new Uint8Array(16 * 8192), view = new DataView(bytes.buffer), used = 0, positions = 0, moves = 0;
  let position: bigint | undefined, counts = new Map<number, number>();
  const flushPosition = () => {
    const selected = [...counts].filter(([, n]) => n >= minGames);
    if (!selected.length) return;
    positions++;
    const max = Math.max(...selected.map(([, n]) => n)), scale = Math.max(1, max / 65535);
    for (const [move, count] of selected) {
      if (used === bytes.length) { parts.push(bytes); bytes = new Uint8Array(16 * 8192); view = new DataView(bytes.buffer); used = 0; }
      view.setBigUint64(used, position!); view.setUint16(used + 8, move); view.setUint16(used + 10, Math.max(1, Math.round(count / scale))); view.setUint32(used + 12, 0);
      used += 16; moves++;
    }
    if (positions % 10000 === 0) progress?.(positions);
  };
  while (heap.length) {
    const r = pop();
    if (r.key !== position) { flushPosition(); counts = new Map(); position = r.key; }
    counts.set(r.move, (counts.get(r.move) || 0) + r.count);
    if (await r.next()) push(r);
  }
  flushPosition();
  if (used) parts.push(bytes.slice(0, used));
  return { blob: new Blob(parts, { type: "application/octet-stream" }), positions, moves };
}
