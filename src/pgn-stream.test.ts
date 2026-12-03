import { describe, expect, it } from "vitest";
import { PgnByteStream } from "./pgn-stream";
import { parseGame } from "./model";

describe("streamed PGN encodings", () => {
  it("preserves mixed UTF-8 and Windows-1252 names across byte boundaries", () => {
    const utf8 = new TextEncoder();
    const a = utf8.encode(
      '[Event "UTF8"]\n[White "José"]\n1.e4 {café} e5 *\n\n',
    );
    const legacyText =
      '[Event "Legacy"]\n[White "Müller"]\n1.d4 {\x93idea\x94 \x80} d5 *\n\n';
    const b = Uint8Array.from(legacyText, (c) => c.charCodeAt(0));
    const c = utf8.encode('[Event "UTF8 again"]\n[White "Łukasz"]\n1.c4 e5 *');
    const bytes = new Uint8Array([...a, ...b, ...c]);
    for (const size of [1, 7, 8192]) {
      const stream = new PgnByteStream();
      const games: string[] = [];
      for (let i = 0; i < bytes.length; i += size)
        games.push(...stream.push(bytes.subarray(i, i + size)));
      games.push(...stream.push(undefined, true));
      expect(games.map((g) => parseGame(g).headers.White)).toEqual([
        "José",
        "Müller",
        "Łukasz",
      ]);
      expect(games[0]).toContain("café");
      expect(games[1]).toContain("“idea” €");
      expect(stream.legacyGames).toBe(1);
    }
  });
  it("handles a fragmented UTF-8 BOM and empty/tiny inputs", () => {
    const stream = new PgnByteStream();
    const bytes = new TextEncoder().encode('\ufeff[Event "BOM"]\n1.e4 *');
    const games = [...bytes].flatMap((b) => stream.push(new Uint8Array([b])));
    games.push(...stream.push(undefined, true));
    expect(games).toHaveLength(1);
    expect(parseGame(games[0]).headers.Event).toBe("BOM");
    expect(new PgnByteStream().push(undefined, true)).toEqual([]);
    expect(
      new PgnByteStream().push(new TextEncoder().encode("*"), true),
    ).toEqual(["*"]);
  });
  it("preserves UTF-8 within a game that also contains legacy bytes", () => {
    const bytes = new Uint8Array([
      ...new TextEncoder().encode('[White "José"]\n1.e4 {legacy '),
      0xb4,
      ...new TextEncoder().encode(" and UTF-8 ♟} e5 *"),
    ]);
    const games = new PgnByteStream().push(bytes, true);
    expect(parseGame(games[0]).headers.White).toBe("José");
    expect(games[0]).toContain("legacy ´ and UTF-8 ♟");
  });
});

describe("headerless game boundaries", () => {
  it("splits bare games at top-level results across every possible byte boundary", () => {
    const text = '1.e4 {not a result 0-1} e5 (1...c5 1/2-1/2) 1-0 {end note} 1-0 $1\n\ufeff[Event "Second"]\n1.d4 * (1.c4 e5)\n\n1.Nf3 Nf6 1/2-1/2\n; still a comment 1.d4 0-1\n1.c4 e5 0-1\n1.g3 *';
    const bytes = new TextEncoder().encode(text);
    for (let cut = 0; cut <= bytes.length; cut++) {
      const stream = new PgnByteStream();
      const games = [...stream.push(bytes.subarray(0, cut)), ...stream.push(bytes.subarray(cut), true)];
      expect(games, `cut ${cut}`).toHaveLength(5);
      const trees = games.map(parseGame);
      expect(trees.map(tree => tree.headers.Result)).toEqual(["1-0", "*", "1/2-1/2", "0-1", "*"]);
      expect(trees.map(tree => tree.nodes[1].san)).toEqual(["e4", "d4", "Nf3", "c4", "g3"]);
      expect(trees[0].nodes[2].comment).toContain("end note");
      expect(trees[1].headers.Event).toBe("Second");
      expect(trees[1].nodes.some(node => node.san === "c4")).toBe(true);
    }
  });
  it("does not split comments, tag values, castling, NAGs or result-like words", () => {
    const text = '[Event "* 1-0 0-1"]\n1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.0-0 {1-0 {nested *}} Nf6 $10 *\n1.d4 d5 *';
    const bytes = new TextEncoder().encode(text), stream = new PgnByteStream();
    const games = [...bytes].flatMap(byte => stream.push(Uint8Array.of(byte)));
    games.push(...stream.push(undefined, true));
    expect(games).toHaveLength(2);
    expect(parseGame(games[0]).nodes.some(node => node.san === "O-O")).toBe(true);
    const invalid = new PgnByteStream().push(new TextEncoder().encode('1.e4 result1-0more e5 *'), true);
    expect(invalid).toHaveLength(1);
    expect(() => parseGame(invalid[0])).toThrow();
  });
});
