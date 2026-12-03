import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { classifyMainline, classifyPositionIndex, GameOpeningClassifier, type OpeningKeys } from "./opening-classifier";
import type { OpeningIndex } from "./openings";
const data = JSON.parse(readFileSync(new URL("../public/openings/names.json", import.meta.url), "utf8"));
const index: OpeningIndex = new Map(data.entries.map(([fen, eco, name, plies]: [string, string, string, number]) => [fen, { eco, name, plies }]));

describe("preparation opening recognition", () => {
  it("recognizes main-line openings, ignoring longer annotation variations", () => {
    const french = classifyMainline("1.e4 e6 (1...c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6) 2.d4 d5 *", index);
    expect(french?.name).toContain("French");
    expect(classifyMainline("1.d4 e6 2.e4 d5 *", index)).toEqual(french);
    expect(classifyMainline("1.e4 c6 2.d4 d5 *", index)?.name).toContain("Caro-Kann");
    expect(classifyMainline("1.e4 c5 2.Nf3 d6 *", index)?.name).toContain("Sicilian");
  });
  it("keeps custom start positions unclassified and refreshes after a game edit", () => {
    expect(classifyMainline('[FEN "7k/8/8/8/8/8/8/K7 w - - 0 1"]\n1.Kb1 *', index)).toBeUndefined();
    const classifier = new GameOpeningClassifier(), game = { id: "same", revision: 1, headers: {}, pgn: "1.e4 e6 *" };
    expect(classifier.game(game, index)?.name).toContain("French");
    expect(classifier.game({ ...game, revision: 2, pgn: "1.e4 c6 *" }, index)?.name).toContain("Caro-Kann");
    expect(classifier.game({ ...game, headers: { ECO: "C00" } }, index)).toBeUndefined();
    expect(game.headers).toEqual({});
  });
  it("verifies all native key words, main-line flags and terminal positions", async () => {
    const french = { eco: "C00", name: "French", plies: 2 }, caro = { eco: "B12", name: "Caro-Kann", plies: 4 };
    const keys: OpeningKeys = new Map([[1, [{ words: [1, 2, 3, 4], opening: french }, { words: [1, 2, 3, 5], opening: caro }]]]);
    const buffer = new ArrayBuffer(24 * 4), view = new DataView(buffer);
    [[4, 0, 4], [5, 0, 0], [9, 1, 4], [5, 2, 4]].forEach(([verifier, game, flags], i) => {
      [1, 2, 3, verifier, game].forEach((word, j) => view.setUint32(i * 24 + j * 4, word));
      view.setUint16(i * 24 + 22, flags);
    });
    const found = await classifyPositionIndex(new Blob([buffer]), keys, 3, () => {});
    expect(found[0]).toEqual(french); // Deeper RAV must not replace the main line.
    expect(found[1]).toBeUndefined(); // Same first key, different verifier.
    expect(found[2]).toEqual(caro); // Move zero is a legitimate terminal marker.
    await expect(classifyPositionIndex(new Blob([buffer]), keys, 3, () => { throw new Error("Cancelled"); })).rejects.toThrow("Cancelled");
  });
});
