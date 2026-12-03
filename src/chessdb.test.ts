import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { indexInput, indexedMove } from "./chessdb";
import { Chess } from "chess.js";
import { parseGame, positionKey, START, mainline } from "./model";

const fixtures = [
  "1.e4 e5 (1...c5 2.Nf3 (2.Nc3)) 2.Nf3 Nc6 3.Bc4 Bc5 4.O-O Nf6 5.d3 O-O 1-0",
  "1.d4 Nf6 2.c4 g6 3.Nc3 Bg7 0-1",
  "1.c4 g6 2.d4 Nf6 3.Nc3 Bg7 1/2-1/2",
  '[SetUp "1"]\n[FEN "7k/P7/8/8/8/8/8/7K w - - 0 1"]\n1.a8=Q+ (1.a8=N) (1.a8=R+) (1.a8=B) *',
  '[SetUp "1"]\n[FEN "7k/8/8/8/8/8/p6K/8 b - - 0 83"]\n83...a1=Q 84.Kg3 *',
  '[FEN "7k/8/8/3pP3/8/8/8/4K3 w - d6 0 2"]\n2.exd6 *',
  '[FEN "k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 2"]\n2.Kf2 *',
  '[FEN "k3r3/3p4/8/4P3/8/8/8/4K3 b - - 0 1"]\n1...d5 2.Kf2 *',
  '[FEN "7k/8/8/8/8/8/8/K7 b - - 0 18"]\n*',
  "1.f3 e5 2.g4 Qh4# 0-1",
  "1.Nf3 Nf6 2.Ng1 Ng8 3.Nf3 Nf6 *",
  "1.e4 e5 2.Nf3 (2.Bc4 -- 3.Qh5 Nc6) Nc6 *",
];
const games = fixtures.map((pgn, i) => ({ id: String(i), revision: 1, pgn }));
const input = indexInput(games);
let module: any;
let logs: string[] = [];
const directory = mkdtempSync(join(tmpdir(), "freebase-chessdb-"));
function call(args: string[]) {
  logs = [];
  module.callMain(args);
  return JSON.parse(logs.join("\n"));
}
beforeAll(async () => {
  const url = pathToFileURL(
    join(process.cwd(), "public/chessdb/chessdb.mjs"),
  ).href;
  const factory = await import(/* @vite-ignore */ url);
  module = await factory.default({
    noInitialRun: true,
    print: (s: string) => logs.push(s),
    printErr: () => {},
  });
  module.FS.writeFile("/input.pgn", input.text);
  const result = call(["book", "/input.pgn", "full"]);
  expect(result.Games).toBe(Object.keys(input.paths).length);
  expect(result["Size of index file (bytes)"]).toBe(input.entries * 16);
});
afterAll(() => rmSync(directory, { recursive: true, force: true }));

describe("real chess_db WebAssembly index", () => {
  it("finds every position, including variations, empty studies and game endings", () => {
    const expected = new Map<string, Set<string>>();
    for (const game of games)
      for (const node of parseGame(game.pgn).nodes) {
        const key = positionKey(node.fen);
        const set = expected.get(key) || new Set();
        set.add(game.id);
        expected.set(key, set);
      }
    for (const [fen, ids] of expected) {
      const result = call(["query", "/input.bin", fen + " 0 1"]);
      const actual = new Set(
        result.hits.map(([offset]: number[]) => input.paths[offset].game),
      );
      expect([...actual].sort(), fen).toEqual([...ids].sort());
    }
  });
  it("preserves legal moves, White results, and mainline/variation identity", () => {
    for (const game of games) {
      const tree = parseGame(game.pgn);
      const main = new Set([0, ...mainline(tree).map((n) => n.id)]);
      for (const node of tree.nodes) {
        const result = call([
          "query",
          "/input.bin",
          positionKey(node.fen) + " 0 1",
        ]);
        const actual = result.hits.filter(
          ([offset]: number[]) => input.paths[offset].game === game.id,
        );
        for (const [offset, raw, score] of actual) {
          expect(score).toBe(
            { "1-0": 0, "0-1": 1, "1/2-1/2": 2, "*": 3 }[tree.headers.Result],
          );
          if (!raw) continue;
          const move = indexedMove(node.fen, raw)!;
          expect(
            tree.nodes.some(
              (n) =>
                n.uci === move.uci &&
                positionKey(tree.nodes[n.parent!].fen) ===
                  positionKey(node.fen),
            ),
          ).toBe(true);
          if (input.paths[offset].mainline)
            expect(
              tree.nodes.some(
                (n) =>
                  main.has(n.id) &&
                  n.uci === move.uci &&
                  positionKey(tree.nodes[n.parent!].fen) ===
                    positionKey(node.fen),
              ),
            ).toBe(true);
        }
      }
    }
  });
  it("retains castling rights and distinguishes legal en-passant rights", () => {
    expect(call(["query", "-", START]).key).toBe("463b96181691fc9c");
    expect(
      call(["query", "/input.bin", START.replace("KQkq", "-")]).hits,
    ).toEqual([]);
    const pinned = "k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 2";
    expect(call(["query", "-", pinned]).key).toBe(
      call(["query", "-", pinned.replace("d6", "-")]).key,
    );
    const legal = "7k/8/8/3pP3/8/8/8/4K3 w - d6 0 2";
    expect(call(["query", "-", legal]).key).not.toBe(
      call(["query", "-", legal.replace("d6", "-")]).key,
    );
  });
  it("supports an empty binary index without hanging at EOF", () => {
    module.FS.writeFile("/empty.bin", new Uint8Array());
    expect(call(["query", "/empty.bin", START]).hits).toEqual([]);
  });
  it("agrees with independent legal replay across a deterministic generated corpus", () => {
    let seed = 57191;
    const corpus = Array.from({ length: 40 }, (_, i) => {
      const board = new Chess();
      for (let ply = 0; ply < 60 && !board.isGameOver(); ply++) {
        const legal = board.moves();
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        board.move(legal[seed % legal.length]);
      }
      return { id: `generated-${i}`, revision: 1, pgn: board.pgn() };
    });
    const batch = indexInput(corpus);
    module.FS.writeFile("/generated.pgn", batch.text);
    const stats = call(["book", "/generated.pgn", "full"]);
    expect(stats["Incorrect moves"]).toBe(0);
    expect(stats["Size of index file (bytes)"]).toBe(batch.entries * 16);
    const expected = new Map<string, Set<string>>();
    for (const game of corpus)
      for (const node of parseGame(game.pgn).nodes) {
        const fen = positionKey(node.fen),
          ids = expected.get(fen) || new Set();
        ids.add(game.id);
        expected.set(fen, ids);
      }
    for (const [fen, ids] of expected) {
      const result = call(["query", "/generated.bin", fen + " 0 1"]);
      expect(
        [
          ...new Set(
            result.hits.map(([offset]: number[]) => batch.paths[offset].game),
          ),
        ].sort(),
        fen,
      ).toEqual([...ids].sort());
    }
  });
  it("splits long games into bounded native paths", () => {
    const moves =
      Array.from(
        { length: 140 },
        (_, i) => `${2 * i + 1}.Nf3 Nf6 ${2 * i + 2}.Ng1 Ng8`,
      ).join(" ") + " *";
    const long = indexInput([{ id: "long", revision: 1, pgn: moves }]);
    expect(Object.keys(long.paths)).toHaveLength(3);
    module.FS.writeFile("/long.pgn", long.text);
    const stats = call(["book", "/long.pgn", "full"]);
    expect(stats["Size of index file (bytes)"]).toBe(long.entries * 16);
  });
  it.skipIf(!process.env.FREEBASE_NATIVE_CHESSDB)(
    "matches the native C++ build byte-for-byte and query-for-query",
    () => {
      const binary = process.env.FREEBASE_NATIVE_CHESSDB!;
      const pgn = join(directory, "input.pgn"),
        index = join(directory, "input.bin");
      writeFileSync(pgn, input.text);
      execFileSync(binary, ["book", pgn, "full"], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      expect(new Uint8Array(readFileSync(index))).toEqual(
        module.FS.readFile("/input.bin"),
      );
      for (const game of games)
        for (const node of parseGame(game.pgn).nodes) {
          const fen = positionKey(node.fen) + " 0 1";
          const native = JSON.parse(
            execFileSync(binary, ["query", index, fen], { encoding: "utf8" }),
          );
          expect(call(["query", "/input.bin", fen])).toEqual(native);
        }
    },
  );
});
