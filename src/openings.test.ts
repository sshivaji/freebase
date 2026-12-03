import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { blankGame, parseGame } from "./model";
import { classifyOpening, type OpeningIndex } from "./openings";
const data = JSON.parse(readFileSync(new URL("../public/openings/names.json", import.meta.url), "utf8"));
const index: OpeningIndex = new Map(data.entries.map(([fen, eco, name]: string[]) => [fen, { eco, name }]));
describe("opening classification", () => {
  it("recognizes move-order transpositions and follows the chosen variation", () => {
    const a = parseGame("1.d4 Nf6 2.c4 e6 3.Nf3 d5 4.Nc3 *"), b = parseGame("1.d4 d5 2.c4 e6 3.Nf3 Nf6 4.Nc3 *");
    const opening = classifyOpening(a, a.nodes.length - 1, index);
    expect(opening?.name).toContain("Queen's Gambit");
    expect(classifyOpening(b, b.nodes.length - 1, index)).toEqual(opening);
    const branches = parseGame('1.e4 e5 (1...c5) 2.Nf3 Nc6 3.Bb5 *');
    expect(classifyOpening(branches, branches.nodes.find((n) => n.san === "c5")!.id, index)?.name).toContain("Sicilian");
    expect(classifyOpening(branches, branches.nodes.length - 1, index)?.name).toContain("Ruy Lopez");
  });
  it("does not mistake arbitrary endgames for openings or modify imported metadata", () => {
    const tree = blankGame("7k/8/8/8/8/8/8/K7 w - - 0 1");
    expect(classifyOpening(tree, 0, index)).toBeUndefined();
    const pgn = parseGame('[ECO "Z99"]\n[Opening "My note"]\n1.e4 c5 *');
    expect(classifyOpening(pgn, pgn.nodes.length - 1, index)?.eco).toBe("B20");
    expect(pgn.headers.Opening).toBe("My note");
    expect(pgn.headers.ECO).toBe("Z99");
  });
});
