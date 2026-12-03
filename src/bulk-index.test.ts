import { beforeAll, describe, expect, it } from "vitest";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { Chess } from "chess.js";
import { mainline, parseGame, positionKey } from "./model";
import { indexedMove } from "./chessdb";
import { commonTrees } from "./bulk-index";
import { mergeBookCounts } from "./book-counts";
import { lookupBook } from "./polyglot";

let m: any,
  output: string[] = [];
function call(args: string[]) {
  output = [];
  m.callMain(args);
  return JSON.parse(output.join("\n"));
}
beforeAll(async () => {
  const f = await import(
    /* @vite-ignore */ pathToFileURL(
      join(process.cwd(), "public/chessdb/chessdb.mjs"),
    ).href
  );
  m = await f.default({
    noInitialRun: true,
    print: (s: string) => output.push(s),
    printErr: () => {},
  });
});
it("builds standard Polyglot books with special moves, ply limits, repetition and analysis controls", async () => {
  const games = [
    '1.Nf3 Nf6 2.Ng1 Ng8 3.Nf3 Nf6 *',
    '1.e4 (1.d4 d5) e5 2.Nf3 -- 3.Bc4 *',
    '[FEN "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 10"]\n10.O-O O-O-O *',
    '[FEN "7k/P7/8/8/8/8/8/7K w - - 0 1"]\n1.a8=N (1.a8=Q+) *',
    '[FEN "7k/8/8/3pP3/8/8/8/4K3 w - d6 0 2"]\n2.exd6 *',
    '[FEN "k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 2"]\n2.Kf2 *',
  ];
  const make = async (plies: number, variations: boolean) => {
    m.FS.writeFile("/book-test.pgn", games.join("\n\n"));
    const result = call(["bulk-book", "/book-test.pgn", "/book-test", "1", String(plies), variations ? "1" : "0"]);
    expect(result.error).toBeUndefined();
    const meta = JSON.parse(m.FS.readFile("/book-test.json", { encoding: "utf8" }));
    expect(meta.games.map((g: any) => g.error)).toEqual(games.map(() => ""));
    const counts = new Blob([m.FS.readFile("/book-test.bin")]);
    const book = await mergeBookCounts([counts], 1);
    return new File([book.blob], "test.bin");
  };
  const file = await make(40, false), start = new Chess().fen();
  const first = await lookupBook(file, start);
  expect(first.map((m) => [m.san, m.weight])).toEqual(expect.arrayContaining([["Nf3", 1], ["e4", 1]]));
  expect(first.some((m) => m.san === "d4")).toBe(false);
  for (const pgn of games.slice(2)) {
    const tree = parseGame(pgn), line = mainline(tree);
    for (const move of line) {
      const entries = await lookupBook(file, tree.nodes[move.parent!].fen);
      expect(entries.some((m) => m.uci === move.uci), move.san).toBe(true);
    }
  }
  const threat = parseGame(games[1]);
  const pass = threat.nodes.find((n) => n.san === "--")!;
  expect(await lookupBook(file, pass.fen)).toEqual([]);
  const withVariations = await make(2, true);
  expect((await lookupBook(withVariations, start)).map((m) => m.san)).toContain("d4");
  const afterE5 = threat.nodes.find((n) => n.san === "e5")!;
  expect(await lookupBook(withVariations, afterE5.fen)).toEqual([]);
});
const fixtures = [
  "1.e4 {idea} e5 2.Nf3 (2.Bc4 -- 3.Qh5 (3.Nf3) Nc6) Nc6 3.Bb5 a6 *",
  "1.d4 Nf6 2.c4 g6 3.Nc3 Bg7 4.e4 d6 5.Nf3 O-O *",
  "1.e4 e5 2.Ngxf3 Nbxc6 3.dxd4 *",
  '[FEN "7k/8/1p6/8/8/8/8/7K b - - 0 17"]\n17...bxb5 *',
  '[FEN "7k/P7/8/8/8/8/8/7K w - - 0 1"]\n1.a8=Q+ (1.a8=N) (1.a8=R+) (1.a8=B) *',
  '[FEN "7k/8/8/8/8/8/p6K/8 b - - 0 83"]\n83...a1Q 84.Kg3 *',
  '[FEN "k3r3/3p4/8/4P3/8/8/8/4K3 b - - 0 1"]\n1...d5 2.Kf2 *',
  '[FEN "7k/8/8/3pP3/8/8/8/4K3 w - d6 0 2"]\n2.exd6 *',
  '[FEN "7k/8/8/3pP3/8/8/8/4K3 w - d6 0 2"]\n2.d6 *',
  "1.f3 e5 2.g4 Qh4# 0-1",
  "1.Nf3 Nf6 2.Ng1 Ng8 3.Nf3 Nf6 *",
  '[FEN "7k/8/8/8/8/8/8/K7 b - - 0 18"]\n*',
];
function build(games: string[]) {
  const pgn = games.map((p, i) => `[Event "Sample ${i}"]\n${p}`).join("\n\n");
  m.FS.writeFile("/bulk-test.pgn", pgn);
  const stats = call(["bulk-build", "/bulk-test.pgn", "/bulk-test", "1"]);
  expect(stats.error).toBeUndefined();
  const meta = JSON.parse(
    m.FS.readFile("/bulk-test.json", { encoding: "utf8" }),
  );
  return { meta, pgn };
}
function verify(games: string[]) {
  const { meta } = build(games);
  expect(meta.games.map((g: any) => g.error)).toEqual(games.map(() => ""));
  const trees = games.map(parseGame);
  const positions = new Map<string, Set<number>>();
  trees.forEach((tree, i) =>
    tree.nodes.forEach((n) => {
      const key = positionKey(n.fen),
        ids = positions.get(key) || new Set<number>();
      ids.add(i);
      positions.set(key, ids);
    }),
  );
  for (const [fen, expected] of positions) {
    const r = call(["bulk-query", "/bulk-test.bin", fen + " 0 1"]);
    expect([...new Set(r.hits.map((h: number[]) => h[0]))].sort(), fen).toEqual(
      [...expected].sort(),
    );
    for (const [id, move, flags] of r.hits) {
      if (!move) continue;
      const tree = trees[id];
      const nodes = flags & 4 ? mainline(tree) : tree.nodes;
      const uci = indexedMove(fen + " 0 1", move)!.uci;
      expect(
        nodes.some(
          (n) =>
            n.parent !== null &&
            n.uci === uci &&
            positionKey(tree.nodes[n.parent].fen) === fen,
        ),
        fen,
      ).toBe(true);
    }
  }
}
describe("bulk C++ PGN import", () => {
  it("does not create phantom games from concatenated BOMs, repeated results or trailing annotations", () => {
    const text = '1.e4 e5 1-0 {end note} 1-0 $1\n\ufeff[Event "Second"]\n1.d4 * (1.c4 e5)\n\n1.Nf3 Nf6 *';
    m.FS.writeFile('/boundaries.pgn', text);
    const result = call(['bulk-build', '/boundaries.pgn', '/boundaries', '1']);
    expect(result.error).toBeUndefined();
    const meta = JSON.parse(m.FS.readFile('/boundaries.json', { encoding: 'utf8' }));
    expect(meta.games.map((g: any) => [g.plies, g.error])).toEqual([[2, ''], [1, ''], [2, '']]);
    expect(meta.games[1].headers.Event).toBe('Second');
  });
  it("agrees with independent replay for branches, pass moves, promotion, castling, en passant and endings", () =>
    verify(fixtures));
  it("agrees across independently generated legal games", () => {
    let seed = 747;
    const games = Array.from({ length: 25 }, () => {
      const b = new Chess();
      for (let i = 0; i < 70 && !b.isGameOver(); i++) {
        const moves = b.moves();
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        b.move(moves[seed % moves.length]);
      }
      return b.pgn();
    });
    verify(games);
  });
  it("target-directed SAN accepts every legal candidate, including check evasions", () => {
    const b = new Chess();
    let seed = 8273;
    const games: string[] = [];
    for (let ply = 0; ply < 100 && !b.isGameOver(); ply++) {
      const moves = b.moves();
      if (ply % 7 === 0 || b.isCheck())
        for (const move of moves) games.push(`[FEN "${b.fen()}"]\n${move} *`);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      b.move(moves[seed % moves.length]);
    }
    verify(games);
  });
  it("target-directed SAN rejects pinned pieces, ignored checks and king x-rays", () => {
    const { meta } = build([
      '[FEN "4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1"]\nNc3 *',
      '[FEN "4r2k/8/8/8/8/8/8/4KB2 w - - 0 1"]\nBg2 *',
      '[FEN "7k/8/8/8/8/8/8/4K2r w - - 0 1"]\nKd1 *',
    ]);
    for (const game of meta.games)
      expect(game.error).toContain("Cannot replay");
  });
  it("rejects a bad branch without retaining partial positions or guessing a move", () => {
    const { meta } = build([
      "1.e4 e5 (1...c5 2.Bh6) *",
      "1.d4 d5 *",
      '[FEN "7k/8/8/2PpP3/8/8/8/4K3 w - d6 0 2"]\n2.d6 *',
    ]);
    expect(meta.games[2].error).toContain("Cannot replay");
    expect(meta.games[0].error).toContain("Cannot replay");
    const r = call(["bulk-query", "/bulk-test.bin", new Chess().fen()]);
    expect([...new Set(r.hits.map((h: number[]) => h[0]))]).toEqual([1]);
  });

  it("frequent-position summaries agree with replay after deletions and repeated visits", () => {
    build(fixtures);
    const active = Uint8Array.from(fixtures, (_, i) => Number(i !== 1));
    const summaries = commonTrees(m.FS.readFile("/bulk-test.bin"), active, 1);
    const trees = fixtures.map(parseGame);
    const positions = new Set(
      trees.flatMap((t) => t.nodes.map((n) => positionKey(n.fen))),
    );
    for (const fen of positions) {
      const key = call(["bulk-key", fen + " 0 1"]).key;
      const expected = new Map<string, number>();
      let total = 0;
      trees.forEach((tree, i) => {
        if (!active[i]) return;
        if (tree.nodes.some((n) => positionKey(n.fen) === fen)) total++;
        const seen = new Set<string>();
        for (const n of mainline(tree))
          if (n.san !== "--" && positionKey(tree.nodes[n.parent!].fen) === fen)
            seen.add(n.uci);
        for (const uci of seen) expected.set(uci, (expected.get(uci) || 0) + 1);
      });
      expect(summaries[key]?.total || 0).toBe(total);
      expect(
        (summaries[key]?.moves || [])
          .map(([move, games]) => [indexedMove(fen + " 0 1", move)!.uci, games])
          .sort(),
      ).toEqual([...expected].sort());
    }
  });
  it("reports unsafe starting FENs without entering the native move generator", () => {
    for (const fen of [
      "8/8/8/8/8/8/k7/K7 w - - 0 1",
      "7k/8/8/4P3/8/8/8/4K3 w - d6 0 2",
      "qqqqqqqk/qqqqqqqq/qq6/8/8/8/8/K7 w - - 0 1",
    ]) {
      expect(call(["bulk-key", fen]).error).toBeTruthy();
    }
  });
  it("leaves an incomplete final record for the next input block", () => {
    const a = '[Event "A"]\n1.e4 {nested {text} [Event "fake"]} e5 *\n\n';
    const b = '[Event "B"]\n1.d4';
    m.FS.writeFile("/parts.pgn", a + b);
    expect(call(["bulk-build", "/parts.pgn", "/parts", "0"]).consumed).toBe(
      a.length,
    );
    expect(
      JSON.parse(m.FS.readFile("/parts.json", { encoding: "utf8" })).games,
    ).toHaveLength(1);
  });

  it("recovers after an unclosed annotation without losing following games", () => {
    const header = (name: string) =>
      `[Event "${name}"]\n[White "A"]\n[Black "B"]\n[Result "*"]\n\n`;
    const bad =
      header("Broken annotation") + "1.e4 {text {unmatched nesting} *\n\n";
    const good = header("After broken annotation") + "1.d4 d5 *\n\n";
    const tail =
      header("Next window") + "1.c4 *\n%" + "x".repeat(8 * 1024 * 1024);
    m.FS.writeFile("/recovery.pgn", bad + good + tail);
    const split = call(["bulk-split", "/recovery.pgn", "0"]);
    expect(split.consumed).toBe(bad.length + good.length);
    const stats = call(["bulk-build", "/recovery.pgn", "/recovery", "0"]);
    expect(stats.consumed).toBe(split.consumed);
    const meta = JSON.parse(
      m.FS.readFile("/recovery.json", { encoding: "utf8" }),
    );
    expect(meta.games).toHaveLength(2);
    expect(meta.games[0].error).toContain("Unclosed PGN");
    expect(meta.games[0].length).toBe(bad.length);
    expect(meta.games[1].error).toBe("");
    expect(meta.games[1].headers.Event).toBe("After broken annotation");
    const found = call(["bulk-query", "/recovery.bin", new Chess().fen()]);
    expect([...new Set(found.hits.map((h: number[]) => h[0]))]).toEqual([1]);

    // The same recovery applies to a malformed final window smaller than 8 MiB.
    m.FS.writeFile("/recovery.pgn", bad + good);
    call(["bulk-build", "/recovery.pgn", "/recovery", "1"]);
    expect(
      JSON.parse(m.FS.readFile("/recovery.json", { encoding: "utf8" })).games,
    ).toHaveLength(2);
  });

  it("keeps quoted header blocks in complete comments and waits for incomplete comments", () => {
    const quoted =
      '[Event "Example"]\n[White "A"]\n[Black "B"]\n[Result "*"]\n\n1.d4 *';
    const prefix = '[Event "Real"]\n1.e4 {\n\n' + quoted;
    m.FS.writeFile("/quoted.pgn", prefix);
    expect(call(["bulk-split", "/quoted.pgn", "0"]).consumed).toBe(0);
    m.FS.writeFile(
      "/quoted.pgn",
      prefix + '\n} e5 *\n\n[Event "Next"]\n1.c4 *',
    );
    call(["bulk-build", "/quoted.pgn", "/quoted", "1"]);
    const meta = JSON.parse(
      m.FS.readFile("/quoted.json", { encoding: "utf8" }),
    );
    expect(meta.games.map((g: any) => [g.headers.Event, g.error])).toEqual([
      ["Real", ""],
      ["Next", ""],
    ]);
  });

  it("salvages intervening games when a later extra brace closes a broken comment", () => {
    const header = (name: string) =>
      `[Event "${name}"]\n[White "A"]\n[Black "B"]\n[Result "*"]\n\n`;
    const records = [
      header("Unclosed") + "1.e4 {unterminated *\n\n",
      header("Middle") + "1.d4 d5 *\n\n",
      header("Extra closing brace") + "1.c4 } Bh6 *\n\n",
      header("Last") + "1.Nf3 Nf6 *\n\n",
    ];
    m.FS.writeFile("/braces.pgn", records.join(""));
    call(["bulk-build", "/braces.pgn", "/braces", "1"]);
    const meta = JSON.parse(
      m.FS.readFile("/braces.json", { encoding: "utf8" }),
    );
    expect(meta.games.map((g: any) => g.headers.Event)).toEqual([
      "Unclosed",
      "Middle",
      "Extra closing brace",
      "Last",
    ]);
    expect(meta.games.map((g: any) => Boolean(g.error))).toEqual([
      true,
      false,
      true,
      false,
    ]);
    expect(meta.games.map((g: any) => g.length)).toEqual(
      records.map((r) => r.length),
    );
  });

  it("isolates unmatched variations and broken tags at the next complete game header", () => {
    const good =
      '[Event "Good"]\n[White "A"]\n[Black "B"]\n[Result "*"]\n\n1.d4 d5 *';
    for (const broken of [
      "1.e4 (1.d4 d5 *",
      "1.e4 ) e5 *",
      '1.e4 [broken "tag',
    ]) {
      m.FS.writeFile("/broken.pgn", '[Event "Bad"]\n' + broken + "\n\n" + good);
      call(["bulk-build", "/broken.pgn", "/broken", "1"]);
      const meta = JSON.parse(
        m.FS.readFile("/broken.json", { encoding: "utf8" }),
      );
      expect(meta.games).toHaveLength(2);
      expect(meta.games[0].error).toBeTruthy();
      expect(meta.games[1].error).toBe("");
    }
  });
});

it.skipIf(!process.env.FREEBASE_NATIVE_CHESSDB)(
  "bulk native and WASM indexes match byte-for-byte and query-for-query",
  async () => {
    const { mkdtempSync, writeFileSync, readFileSync, rmSync } =
      await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { execFileSync } = await import("node:child_process");
    const dir = mkdtempSync(join(tmpdir(), "freebase-bulk-"));
    try {
      const { pgn } = build(fixtures),
        path = join(dir, "input.pgn"),
        prefix = join(dir, "out");
      writeFileSync(path, pgn);
      execFileSync(process.env.FREEBASE_NATIVE_CHESSDB!, [
        "bulk-build",
        path,
        prefix,
        "1",
      ]);
      expect(new Uint8Array(readFileSync(prefix + ".bin"))).toEqual(
        m.FS.readFile("/bulk-test.bin"),
      );
      expect(JSON.parse(readFileSync(prefix + ".json", "utf8"))).toEqual(
        JSON.parse(m.FS.readFile("/bulk-test.json", { encoding: "utf8" })),
      );
      for (const p of fixtures)
        for (const n of parseGame(p).nodes) {
          const native = JSON.parse(
            execFileSync(
              process.env.FREEBASE_NATIVE_CHESSDB!,
              ["bulk-query", prefix + ".bin", n.fen],
              { encoding: "utf8" },
            ),
          );
          expect(call(["bulk-query", "/bulk-test.bin", n.fen])).toEqual(native);
        }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
