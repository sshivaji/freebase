import { describe, it, expect } from "vitest";
import {
  blankGame,
  parseGame,
  serializeGame,
  splitGames,
  PgnSplitter,
  playMove,
  positionKey,
  mainline,
  START,
} from "./model";
import { parseInfo, parseOption, uciPosition } from "./engine";
import { polyglotKey } from "./polyglot";

describe("PGN fidelity", () => {
  it("replays origin-qualified legacy moves without guessing ambiguous origins", () => {
    const tree = parseGame(
      '[FEN "7k/8/1p6/8/8/8/8/7K b - - 0 17"]\n17...bxb5 *',
    );
    expect(tree.nodes[1].uci).toBe("b6b5");
    expect(tree.nodes[1].san).toBe("b5");
    expect(parseGame(serializeGame(tree)).nodes[1].fen).toBe(tree.nodes[1].fen);
    expect(() =>
      parseGame('[FEN "7k/8/8/8/8/1N6/8/1N5K w - - 0 1"]\n1.Nbxd2 *'),
    ).toThrow("Cannot replay");
    expect(() =>
      parseGame('[FEN "7k/8/8/1p6/8/8/8/7K b - - 0 17"]\n17...bxb6 *'),
    ).toThrow("Cannot replay");
  });
  it("keeps a variation introduction with its branch", () => {
    const tree = parseGame(
      "1. e4 e5 ( {Sicilian alternative} 1...c5 2.Nf3 ) 2.Nf3 *",
    );
    const variation = tree.nodes.find((n) => n.san === "c5")!;
    expect(variation.before).toBe("Sicilian alternative");
    expect(
      parseGame(serializeGame(tree)).nodes.find((n) => n.san === "c5")!.before,
    ).toBe(variation.before);
    expect(tree.nodes.find((n) => n.san === "e4")!.comment).toBe("");
  });
  it("round trips branches, arbitrary NAGs, directives and escaped headers", () => {
    const pgn =
      '[Event "A \\"quoted\\" event"]\n[White "Alpha"]\n[Black "Beta"]\n[Result "*"]\n\n{start} 1.e4$1 {keep [%cal Ge2e4] [%eval 0.20]} e5 (1... c5 $220 2. Nf3 (2. Nc3)) 2.Nf3 Nc6 *';
    const a = parseGame(pgn),
      b = parseGame(serializeGame(a));
    const normalize = (t: typeof a) =>
      t.nodes.map((n) => ({
        fen: n.fen,
        comment: n.comment,
        nags: n.nags,
        parent: n.parent,
        children: n.children,
      }));
    expect(normalize(b)).toEqual(normalize(a));
    expect(b.headers).toEqual(a.headers);
  });
  it("supports black-to-move FEN and underpromotions", () => {
    const t = parseGame(
      '[FEN "7k/8/8/8/8/8/p6K/8 b - - 0 83"]\n[SetUp "1"]\n83...a1=N *',
    );
    expect(t.nodes[1].uci).toBe("a2a1n");
    expect(parseGame(serializeGame(t)).nodes[1].fen).toBe(t.nodes[1].fen);
  });
  it("rejects illegal moves instead of silently losing the rest of a game", () =>
    expect(() => parseGame("1.e4 e5 2.Bh6 Nf6 *")).toThrow("Cannot replay"));
  it("preserves existing branches when playing a new move", () => {
    const t = blankGame();
    playMove(t, 0, "e2e4");
    playMove(t, 0, "d2d4");
    playMove(t, 0, "e2e4");
    expect(t.nodes[0].children).toHaveLength(2);
    expect(mainline(t)[0].san).toBe("e4");
  });
  it("splits streaming PGN without breaking bracketed comments or tags", () => {
    const text =
      '[Event "first"]\n1.e4 {text [Event "fake"]} e5 *\n\n[Event "second"]\n1.d4 d5 *';
    const splitter = new PgnSplitter();
    const games: string[] = [];
    for (const ch of text) games.push(...splitter.push(ch));
    games.push(...splitter.push("", true));
    expect(games).toEqual(splitGames(text));
    expect(games).toHaveLength(2);
  });
  it("isolates tags containing unescaped quotes without merging following games", () => {
    const text =
      '[Event "Internet g/8\'+2\"\"]\n1.e4 e5 *\n[Event "Next"]\n1.d4 d5 *';
    const splitter = new PgnSplitter();
    const games: string[] = [];
    for (const c of text) games.push(...splitter.push(c));
    games.push(...splitter.push("", true));
    expect(games).toHaveLength(2);
    const first = parseGame(games[0]);
    expect(first.headers.Event).toBe("Internet g/8'+2\"");
    expect(parseGame(serializeGame(first)).headers.Event).toBe(
      first.headers.Event,
    );
    expect(parseGame(games[1]).headers.Event).toBe("Next");
  });
  it("keeps nested annotation text from consuming later reference games", () => {
    const text =
      '[Event "Annotated"]\n1.e4 {idea {nested [Event "quoted"]} still commentary (not a move)} e5 *\n[Event "Next"]\n1.d4 d5 *';
    const splitter = new PgnSplitter();
    const games: string[] = [];
    for (const c of text) games.push(...splitter.push(c));
    games.push(...splitter.push("", true));
    expect(games).toHaveLength(2);
    const first = parseGame(games[0]);
    expect(first.nodes[1].comment).toContain(
      '[nested [Event "quoted"]] still commentary',
    );
    expect(mainline(first).map((n) => n.san)).toEqual(["e4", "e5"]);
    expect(parseGame(serializeGame(first)).nodes[1].comment).toBe(
      first.nodes[1].comment,
    );
    expect(parseGame(games[1]).headers.Event).toBe("Next");
  });
});
describe("position and engine contracts", () => {
  it("matches the published Polyglot starting-position hash", () =>
    expect(polyglotKey(START)).toBe(0x463b96181691fc9cn));
  it("merges transpositions but preserves castling rights", () => {
    const a = mainline(parseGame("1.d4 Nf6 2.c4 g6 3.Nc3 Bg7 *")).at(-1)!.fen;
    const b = mainline(parseGame("1.c4 g6 2.d4 Nf6 3.Nc3 Bg7 *")).at(-1)!.fen;
    expect(positionKey(a)).toBe(positionKey(b));
    expect(positionKey(START)).not.toBe(
      positionKey(START.replace("KQkq", "-")),
    );
  });
  it("normalizes all engine scores to White and sends position history", () => {
    expect(
      parseInfo("info depth 12 score cp 71 pv e7e5 g1f3", "b")?.score.value,
    ).toBe(-71);
    expect(
      parseInfo("info depth 12 score mate -3 pv e7e5", "b")?.score.value,
    ).toBe(3);
    const t = parseGame("1.e4 e5 *");
    expect(uciPosition(t, 2)).toContain("moves e2e4 e7e5");
  });
  it("analyzes a book's threat variation from the diagram after its pass", () => {
    const t = parseGame("1.e4 e5 2.Nf3 (2.Bc4 -- 3.Qh5 Nc6) Nc6 *");
    const pass = t.nodes.find((n) => n.san === "--")!;
    const queen = t.nodes.find((n) => n.san === "Qh5")!;
    expect(uciPosition(t, pass.id)).toBe(`position fen ${pass.fen}`);
    expect(uciPosition(t, queen.id)).toBe(
      `position fen ${pass.fen} moves d1h5`,
    );
    expect(uciPosition(t, t.nodes.at(-1)!.id)).toContain(
      "moves e2e4 e7e5 g1f3 b8c6",
    );
    expect(parseGame(serializeGame(t)).nodes.map((n) => n.fen)).toEqual(
      t.nodes.map((n) => n.fen),
    );
  });
  it("parses UCI option bounds and choices", () => {
    expect(
      parseOption("option name Hash type spin default 16 min 1 max 1024"),
    ).toMatchObject({ name: "Hash", min: 1, max: 1024 });
    expect(
      parseOption(
        "option name Style type combo default Normal var Normal var Aggressive",
      )?.choices,
    ).toEqual(["Normal", "Aggressive"]);
  });
});
