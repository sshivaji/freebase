import { expect, test } from "vitest";
import { blankGame, parseGame, serializeGame } from "./model";
import { checkClock, clockValues, newPractice, pausePractice, practiceMove, resignPractice, resumePractice } from "./practice-play";

const settings = { side: "w" as const, minutes: 1, increment: 2, engine: "Test engine" };
test("practice keeps the selected history, removes future moves and protects the source", () => {
  const source = parseGame('[White "Original"]\n1.e4 {hint} e5 (1...c5 2.Nf3) 2.Bc4 *'), before = serializeGame(source);
  const current = source.nodes.find((n) => n.san === "c5")!.id;
  let session = resumePractice(newPractice(source, current, settings), 1000);
  session = practiceMove(session, "d4", 2500);
  expect(session.tree.nodes.map((n) => n.san)).toEqual(["", "e4", "c5", "d4"]);
  expect(session.tree.nodes[3].comment).toBe("[%clk 0:01:01]");
  expect(session.clocks).toEqual({ w: 60500, b: 60000 });
  expect(session.tree.headers.White).toBe("You");
  expect(session.tree.headers.PracticeFromPly).toBe("2");
  expect(serializeGame(source)).toBe(before);
});
test("pauses settle only the moving clock and resume does not charge pause time", () => {
  let session = resumePractice(newPractice(blankGame(), 0, settings), 1000);
  session = pausePractice(session, 4000);
  expect(clockValues(session, 99000)).toEqual({ w: 57000, b: 60000 });
  session = resumePractice(session, 100000);
  session = practiceMove(session, "e4", 101000);
  expect(clockValues(session, 104000)).toEqual({ w: 58000, b: 57000 });
  expect(session.tree.headers.Result).toBe("*");
});
test("an expired clock wins the race with a move or resignation and cannot gain increment", () => {
  const session = resumePractice(newPractice(blankGame(), 0, settings), 1000);
  for (const result of [practiceMove(session, "e4", 61000), resignPractice(session, 61000), pausePractice(session, 61000)]) {
    expect(result.phase).toBe("finished");
    expect(result.current).toBe(0);
    expect(result.tree.headers.Result).toBe("0-1");
    expect(result.tree.headers.Termination).toBe("time forfeit");
    expect(result.clocks!.w).toBe(0);
  }
  expect(checkClock(session, 60999)).toBe(session);
});
test("full repetition history is retained and finishes a practice draw", () => {
  const source = parseGame("1.Nf3 Nf6 2.Ng1 Ng8 3.Nf3 Nf6 4.Ng1 *");
  let session = resumePractice(newPractice(source, source.nodes.length - 1, settings), 0);
  session = practiceMove(session, "Ng8", 1000);
  expect(session.phase).toBe("finished");
  expect(session.tree.headers.Result).toBe("1/2-1/2");
  expect(session.message).toContain("threefold");
});
test("checkmate, underpromotion, bare-king timeout and resignation produce replayable games", () => {
  const source = parseGame("1.f3 e5 2.g4 *");
  let mate = resumePractice(newPractice(source, 3, settings), 0);
  mate = practiceMove(mate, "Qh4#", 100);
  expect(mate.tree.headers.Result).toBe("0-1");
  expect(parseGame(serializeGame(mate.tree)).nodes.at(-1)!.san).toBe("Qh4#");
  const endgame = blankGame("7k/8/8/8/8/8/p7/7K b - - 0 38");
  const black = resumePractice(newPractice(endgame, 0, { ...settings, side: "b" }), 0);
  const promotion = practiceMove(black, "a1=N", 1000);
  expect(promotion.tree.headers.Result).toBe("1/2-1/2");
  expect(parseGame(serializeGame(promotion.tree)).nodes[1].san).toBe("a1=N");
  expect(checkClock(black, 60000).tree.headers.Result).toBe("1/2-1/2");
  expect(resignPractice(black, 1000).tree.headers.Result).toBe("1-0");
});
test("untimed practice has no clock tags and rejects illegal moves without altering state", () => {
  const session = resumePractice(newPractice(blankGame(), 0, { ...settings, minutes: 0 }), 0);
  expect(() => practiceMove(session, "e5", 1000)).toThrow();
  expect(session.current).toBe(0);
  expect(checkClock(session, 1e10)).toBe(session);
  expect(practiceMove(session, "e4", 1e10).tree.nodes[1].comment).toBe("");
  expect(session.tree.headers.TimeControl).toBe("-");
});
