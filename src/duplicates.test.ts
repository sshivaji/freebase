import { test, expect } from "vitest";
import { parseGame, serializeGame, mainline, type GameRecord } from "./model";
import { duplicateBucket, duplicateIdentity, previewDuplicateMerge } from "./duplicates";

const headers = '[White "Alpha, Alex"]\n[Black "Beta, Ben"]\n[Date "2026.10.13"]\n';
function game(id: string, pgn: string): GameRecord { const tree = parseGame(pgn); return { id, revision: 1, pgn, headers: tree.headers, plies: mainline(tree).length } as GameRecord; }
test("duplicate merging preserves both trees, root and move comments, all symbols and reviewed header values", () => {
  const a = game("a", headers + '[Event "Source A"]\n[Custom "Keep A"]\n\n{Root A} 1.e4 $1 {Note A} e5 (1...c5 2.Nf3) 2.Nf3 *');
  const b = game("b", headers + '[Event "Source B"]\n[Annotator "Other author"]\n\n{Root B} 1.e4 $2 {Note B} (1.d4 d5) e5 2.Nf3 (2.Bc4 Nc6) *');
  const preview = previewDuplicateMerge([a, b], "a", { Event: "Source B" });
  const tree = parseGame(preview.pgn);
  expect(tree.headers).toMatchObject({ Event: "Source B", Custom: "Keep A", Annotator: "Other author" });
  expect(tree.nodes[0].comment).toBe("Root A\nRoot B");
  expect(tree.nodes[1]).toMatchObject({ comment: "Note A\nNote B", nags: [1, 2] });
  expect(tree.nodes.map((node) => node.san)).toEqual(expect.arrayContaining(["d4", "c5", "Bc4"]));
  expect(mainline(tree).map((node) => node.san)).toEqual(["e4", "e5", "Nf3"]);
  expect(preview.conflicts).toContainEqual({ field: "Event", values: ["Source A", "Source B"], selected: "Source A" });
  expect(preview.annotationConflictCount).toBe(2);
  expect(a.pgn).toContain("Source A"); expect(b.pgn).toContain("Root B");
});
test("a shared opening prefix, a different starting position, initials or a different day do not establish duplication", () => {
  const a = game("a", headers + "\n1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6 8.c3 O-O *");
  for (const pgn of [a.pgn.replace("8.c3", "8.d3"), a.pgn.replace("2026.10.13", "2026.10.14"), a.pgn.replace("Alpha, Alex", "Alpha, A."),
    a.pgn.replace('\n1.e4', '\n[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 4 12"]\n12.e4')]) {
    const b = game("b", pgn);
    expect(() => previewDuplicateMerge([a, b], "a")).toThrow("complete mainlines");
  }
  expect(duplicateBucket(a)).toBe(duplicateBucket(game("b", a.pgn.replace("2026.10.13", "2026.10.14"))));
});
test("known metadata permits conservative case and spacing matching; unknown games require full canonical equality", () => {
  const a = game("a", headers + "\n1.e4 e5 *"), b = game("b", a.pgn.replace("Alpha, Alex", " ALPHA,   Alex ") + " ");
  expect(duplicateIdentity(parseGame(a.pgn))).toBe(duplicateIdentity(parseGame(b.pgn)));
  expect(previewDuplicateMerge([a, b], "a").pgn).toContain("Alpha, Alex");
  const unknown = game("unknown", "1.e4 e5 *");
  expect(duplicateIdentity(parseGame(unknown.pgn))).toBeUndefined();
  expect(serializeGame(parseGame(previewDuplicateMerge([unknown, game("copy", unknown.pgn)], "unknown").pgn))).toBe(serializeGame(parseGame(unknown.pgn)));
  expect(() => previewDuplicateMerge([unknown, game("copy", "1.e4 {Other analysis} e5 *")], "unknown")).toThrow();
  const tagged = game("tagged", '[First "A"]\n[Second "B"]\n\n1.e4 e5 *');
  expect(previewDuplicateMerge([tagged, game("reordered", '[Second "B"]\n[First "A"]\n\n1.e4 e5 *')], "tagged").pgn).toContain('[First "A"]');
});
