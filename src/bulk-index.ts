import { callWasmMain } from "./wasm-main";
import { CHESSDB_BUILD } from "./chessdb";

export interface NativeGame {
  offset: number;
  length: number;
  headers: Record<string, string>;
  plies: number;
  fingerprint: string;
  annotated: boolean;
  legacy: boolean;
  error: string;
}
export interface NativeMeta {
  consumed: number;
  games: NativeGame[];
}
export type NativeHit = [game: number, move: number, flags: number];

function hashes(key: string) {
  return [
    (parseInt(key.slice(0, 8), 16) ^ parseInt(key.slice(8, 16), 16)) >>> 0,
    (parseInt(key.slice(16, 24), 16) ^ parseInt(key.slice(24, 32), 16)) | 1,
  ];
}
export function possiblyContains(filter: Uint8Array, key: string) {
  const [a, b] = hashes(key),
    mask = filter.length * 8 - 1;
  for (let j = 0; j < 7; j++) {
    const bit = (a + Math.imul(j, b)) & mask;
    if (!(filter[bit >>> 3] & (1 << (bit & 7)))) return false;
  }
  return true;
}
function directory(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let unique = 0,
    p0 = -1,
    p1 = -1,
    p2 = -1,
    p3 = -1;
  for (let i = 0; i < bytes.length; i += 24) {
    const a = view.getUint32(i),
      b = view.getUint32(i + 4),
      c = view.getUint32(i + 8),
      d = view.getUint32(i + 12);
    if (a !== p0 || b !== p1 || c !== p2 || d !== p3) unique++;
    p0 = a;
    p1 = b;
    p2 = c;
    p3 = d;
  }
  let bits = 64;
  while (bits < unique * 12) bits *= 2;
  const filter = new Uint8Array(bits / 8),
    mask = bits - 1;
  for (let i = 0; i < bytes.length; i += 24) {
    const a = (view.getUint32(i) ^ view.getUint32(i + 4)) >>> 0;
    const b = (view.getUint32(i + 8) ^ view.getUint32(i + 12)) | 1;
    for (let j = 0; j < 7; j++) {
      const bit = (a + Math.imul(j, b)) & mask;
      filter[bit >>> 3] |= 1 << (bit & 7);
    }
  }
  return filter;
}

/** Bounded bulk calls: C++ reads PGN, checks every branch, and creates the
 * searchable binary directly. No JavaScript chess replay on the import path. */
export class BulkIndex {
  private module?: Promise<any>;
  private output: string[] = [];
  private load() {
    return (this.module ||= (async () => {
      const base = new URL(
        import.meta.env.BASE_URL + "chessdb/",
        self.location.origin,
      ).href;
      const factory = await import(
        /* @vite-ignore */ base + "chessdb.mjs?v=" + CHESSDB_BUILD
      );
      const m = await factory.default({
        noInitialRun: true,
        locateFile: (name: string) => base + name + "?v=" + CHESSDB_BUILD,
        print: (s: string) => this.output.push(s),
        printErr: () => {},
      });
      m.FS.mkdir("/bulk-mount");
      return m;
    })().catch((error) => {
      this.module = undefined;
      throw error;
    }));
  }
  private call(m: any, args: string[]) {
    this.output = [];
    const code = callWasmMain(m, args);
    const result = JSON.parse(this.output.join("\n"));
    if (code || result.error)
      throw new Error(result.error || "Native database operation failed");
    return result;
  }
  async build(bytes: Uint8Array, final: boolean) {
    const built = await this.buildRaw(bytes, final);
    return {
      ...built,
      meta: JSON.parse(new TextDecoder().decode(built.metadata)) as NativeMeta,
    };
  }
  async split(bytes: Uint8Array, final: boolean): Promise<number> {
    const m = await this.load();
    try {
      m.FS.writeFile("/bulk.pgn", bytes);
      return this.call(m, ["bulk-split", "/bulk.pgn", final ? "1" : "0"])
        .consumed;
    } finally {
      if (m.FS.analyzePath("/bulk.pgn").exists) m.FS.unlink("/bulk.pgn");
    }
  }
  async buildRaw(bytes: Uint8Array, final: boolean) {
    const m = await this.load();
    try {
      m.FS.writeFile("/bulk.pgn", bytes);
      const result = this.call(m, [
        "bulk-build",
        "/bulk.pgn",
        "/bulk-out",
        final ? "1" : "0",
      ]);
      const metadata: Uint8Array<ArrayBuffer> = m.FS.readFile("/bulk-out.json");
      const index: Uint8Array<ArrayBuffer> = m.FS.readFile("/bulk-out.bin");
      const scout: Uint8Array<ArrayBuffer> = m.FS.readFile("/bulk-out.scout");
      return {
        metadata,
        scout: new Blob([scout]),
        bytes: index,
        index: new Blob([index]),
        filter: directory(index),
        timings: result.timings as Record<string, number>,
      };
    } finally {
      for (const name of ["/bulk.pgn", "/bulk-out.json", "/bulk-out.bin", "/bulk-out.scout"])
        if (m.FS.analyzePath(name).exists) m.FS.unlink(name);
    }
  }
  async book(bytes: Uint8Array, final: boolean, plies: number, variations: boolean) {
    const m = await this.load();
    try {
      m.FS.writeFile("/book-input.pgn", bytes);
      this.call(m, ["bulk-book", "/book-input.pgn", "/book-output", final ? "1" : "0", String(plies), variations ? "1" : "0"]);
      const meta: NativeMeta = JSON.parse(new TextDecoder().decode(m.FS.readFile("/book-output.json")));
      const entries: Uint8Array<ArrayBuffer> = m.FS.readFile("/book-output.bin");
      return { meta, counts: new Blob([entries]) };
    } finally {
      for (const name of ["/book-input.pgn", "/book-output.json", "/book-output.bin"])
        if (m.FS.analyzePath(name).exists) m.FS.unlink(name);
    }
  }
  async scout(bytes: Uint8Array) {
    const m = await this.load();
    try {
      m.FS.writeFile("/scout-input.pgn", bytes);
      const result = this.call(m, ["bulk-scout", "/scout-input.pgn", "/scout-out", "1"]);
      const index: Uint8Array<ArrayBuffer> = m.FS.readFile("/scout-out.scout");
      return { index: new Blob([index]), games: result.games as number, rejected: result.rejected as number };
    } finally {
      for (const name of ["/scout-input.pgn", "/scout-out.scout"])
        if (m.FS.analyzePath(name).exists) m.FS.unlink(name);
    }
  }
  async key(fen: string): Promise<string> {
    return this.call(await this.load(), ["bulk-key", fen]).key;
  }
  async probe(index: Blob, fen: string): Promise<NativeHit[]> {
    const m = await this.load();
    m.FS.mount(
      m.FS.filesystems.WORKERFS,
      { blobs: [{ name: "index.bin", data: index }] },
      "/bulk-mount",
    );
    try {
      return this.call(m, ["bulk-query", "/bulk-mount/index.bin", fen]).hits;
    } finally {
      m.FS.unmount("/bulk-mount");
    }
  }
}

export interface TreeSummary {
  total: number;
  moves: [number, number, number, number, number][];
}
/** Cache only frequently occurring positions. Every count uses the current
 * active-game mask and deduplicates repeated visits and variation paths. */
export function commonTrees(
  bytes: Uint8Array,
  active: Uint8Array,
  minimum = 64,
) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const trees: Record<string, TreeSummary> = {};
  let start = 0;
  while (start < bytes.length) {
    let end = start + 24;
    const k0 = view.getUint32(start),
      k1 = view.getUint32(start + 4),
      k2 = view.getUint32(start + 8),
      k3 = view.getUint32(start + 12);
    while (
      end < bytes.length &&
      view.getUint32(end) === k0 &&
      view.getUint32(end + 4) === k1 &&
      view.getUint32(end + 8) === k2 &&
      view.getUint32(end + 12) === k3
    )
      end += 24;
    if ((end - start) / 24 >= minimum) {
      let total = 0,
        lastGame = -1,
        lastMoveGame = -1,
        lastMove = -1;
      const counts = new Map<
        number,
        [number, number, number, number, number]
      >();
      for (let i = start; i < end; i += 24) {
        const game = view.getUint32(i + 16),
          move = view.getUint16(i + 20),
          flags = view.getUint16(i + 22);
        if (!active[game]) continue;
        if (game !== lastGame) {
          total++;
          lastGame = game;
        }
        if (
          !(flags & 4) ||
          !move ||
          (game === lastMoveGame && move === lastMove)
        )
          continue;
        lastMoveGame = game;
        lastMove = move;
        const count = counts.get(move) || [move, 0, 0, 0, 0];
        count[1]++;
        if ((flags & 3) === 0) count[2]++;
        else if ((flags & 3) === 1) count[4]++;
        else if ((flags & 3) === 2) count[3]++;
        counts.set(move, count);
      }
      if (total >= minimum)
        trees[
          [k0, k1, k2, k3].map((k) => k.toString(16).padStart(8, "0")).join("")
        ] = { total, moves: [...counts.values()] };
    }
    start = end;
  }
  return trees;
}
