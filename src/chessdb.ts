import { callWasmMain } from "./wasm-main";
import { Chess } from "chess.js";
import {
  type GameRecord,
  type GameTree,
  type MoveNode,
  parseGame,
  positionKey,
} from "./model";

export const INDEX_VERSION = 1;
export const CHESSDB_BUILD = "bulk-9";
export interface IndexPath {
  game: string;
  revision: number;
  mainline: boolean;
}
export interface PositionChunk {
  id: string;
  db: string;
  version: number;
  bytes: Blob;
  paths: Record<string, IndexPath>;
  keys: string[];
}
export interface IndexHit extends IndexPath {
  move: number;
  result: number;
}

/** Bounded, annotation-free paths for the native parser. Each RAV is indexed
 * from its actual branching FEN. Shared prefixes do not become extra games. */
export function indexInput(
  games: (Pick<GameRecord, "id" | "revision" | "pgn"> & { tree?: GameTree })[],
) {
  const parts: string[] = [];
  const paths: Record<string, IndexPath> = {};
  let length = 0,
    entries = 0;
  for (const game of games) {
    const tree = game.tree || parseGame(game.pgn);
    const pending = [
      { parent: 0, child: tree.nodes[0].children[0], mainline: true },
    ];
    // Sibling branches at the root are not visited by the first path's loop.
    for (const child of tree.nodes[0].children.slice(1))
      pending.push({ parent: 0, child, mainline: false });
    while (pending.length) {
      const path = pending.shift()!;
      const fen = tree.nodes[path.parent].fen;
      let current: number | undefined = path.child;
      const moves: string[] = [];
      while (current !== undefined && moves.length < 256) {
        const node: MoveNode = tree.nodes[current];
        const before = tree.nodes[node.parent!].fen.split(" ");
        moves.push(
          `${before[5]}${before[1] === "w" ? "." : "..."} ${node.san}`,
        );
        for (const child of node.children.slice(1))
          pending.push({ parent: current, child, mainline: false });
        const next: number | undefined = node.children[0];
        if (moves.length === 256 && next !== undefined)
          pending.push({
            parent: current,
            child: next,
            mainline: path.mainline,
          });
        current = next;
      }
      const raw = `[Event "Index"]\n[FEN "${fen}"]\n\n${moves.join(" ")} ${tree.headers.Result}`;
      // Native learn fields store byte offsets aligned to eight bytes.
      const text = raw + " ".repeat((8 - ((raw.length + 1) % 8)) % 8) + "\n";
      paths[length] = {
        game: game.id,
        revision: game.revision,
        mainline: path.mainline,
      };
      parts.push(text);
      length += text.length;
      entries += moves.length + 1;
    }
  }
  return { text: parts.join(""), paths, entries };
}

/** Decode native Polyglot moves with legal SAN; handles castling and promotions. */
export function indexedMove(fen: string, raw: number) {
  if (!raw) return null;
  const board = new Chess(fen);
  const square = (s: number) =>
    String.fromCharCode(97 + (s % 8)) + (1 + Math.floor(s / 8));
  const from = square((raw >> 6) & 63);
  let to = square(raw & 63);
  if (board.get(from as any)?.type === "k") {
    if (from === "e1" && to === "h1") to = "g1";
    if (from === "e1" && to === "a1") to = "c1";
    if (from === "e8" && to === "h8") to = "g8";
    if (from === "e8" && to === "a8") to = "c8";
  }
  const promotion = ["", "n", "b", "r", "q"][(raw >> 12) & 7];
  const move = board.move({ from, to, promotion });
  return { uci: from + to + (promotion || ""), san: move.san };
}

/** One instance belongs to the database worker. Calls below are synchronous
 * after initialization, so concurrent database requests cannot interleave FS use. */
export class ChessDbIndex {
  private module: Promise<any> | undefined;
  private output: string[] = [];
  private load() {
    if (!this.module) {
      const base = new URL(
        import.meta.env.BASE_URL + "chessdb/",
        self.location.origin,
      ).href;
      this.module = import(
        /* @vite-ignore */ base + "chessdb.mjs?v=" + CHESSDB_BUILD
      )
        .then((m) =>
          m.default({
            noInitialRun: true,
            locateFile: (name: string) => base + name + "?v=" + CHESSDB_BUILD,
            print: (s: string) => this.output.push(s),
            printErr: () => {},
          }),
        )
        .then((m) => {
          m.FS.mkdir("/index");
          return m;
        })
        .catch((error) => {
          this.module = undefined;
          throw error;
        });
    }
    return this.module;
  }
  private call(module: any, args: string[]): any {
    this.output = [];
    const code = callWasmMain(module, args);
    if (code) throw new Error("chess_db index operation failed");
    return JSON.parse(this.output.join("\n"));
  }
  async key(fen: string): Promise<string> {
    const canonical = positionKey(fen) + " 0 1";
    return this.call(await this.load(), ["query", "-", canonical]).key;
  }
  async build(
    db: string,
    games: (Pick<GameRecord, "id" | "revision" | "pgn"> & {
      tree?: GameTree;
    })[],
  ): Promise<PositionChunk> {
    const input = indexInput(games);
    // Batches are small; reject unusually large single studies rather than
    // silently creating an incomplete index or exhausting the browser heap.
    if (input.text.length > 8 * 1024 * 1024)
      throw new Error(
        "This index batch exceeds 8 MB. Split the study into smaller games.",
      );
    const module = await this.load();
    try {
      module.FS.writeFile("/input.pgn", input.text);
      const stats = this.call(module, ["book", "/input.pgn", "full"]);
      const bytes: Uint8Array = module.FS.readFile("/input.bin");
      if (
        stats.Games !== Object.keys(input.paths).length ||
        stats["Incorrect moves"] !== 0 ||
        bytes.length !== input.entries * 16
      )
        throw new Error(
          `chess_db could not index every position (${stats.Games}/${Object.keys(input.paths).length} paths, ${bytes.length / 16}/${input.entries} positions, ${stats["Incorrect moves"]} move corrections). No incomplete index was saved.`,
        );
      const view = new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      );
      const keys = new Set<string>();
      for (let offset = 0; offset < bytes.length; offset += 16)
        keys.add(
          db + "|" + view.getBigUint64(offset).toString(16).padStart(16, "0"),
        );
      return {
        id: crypto.randomUUID(),
        db,
        version: INDEX_VERSION,
        bytes: new Blob([bytes as Uint8Array<ArrayBuffer>]),
        paths: input.paths,
        keys: [...keys],
      };
    } finally {
      for (const file of ["/input.pgn", "/input.bin"])
        if (module.FS.analyzePath(file).exists) module.FS.unlink(file);
    }
  }
  async probe(chunk: PositionChunk, fen: string): Promise<IndexHit[]> {
    if (chunk.version !== INDEX_VERSION)
      throw new Error(
        "Rebuild this database position index to use the current version.",
      );
    const module = await this.load();
    // WORKERFS seeks within the Blob; it does not copy the entire index to WASM.
    module.FS.mount(
      module.FS.filesystems.WORKERFS,
      { blobs: [{ name: "data.bin", data: chunk.bytes }] },
      "/index",
    );
    try {
      const raw = this.call(module, [
        "query",
        "/index/data.bin",
        positionKey(fen) + " 0 1",
      ]);
      return raw.hits.map(([offset, move, result]: number[]) => {
        const path = chunk.paths[offset];
        if (!path)
          throw new Error(
            "Position index has an invalid game reference. Rebuild the index.",
          );
        return { ...path, move, result };
      });
    } finally {
      module.FS.unmount("/index");
    }
  }
}
