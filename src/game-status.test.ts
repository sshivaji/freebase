import { expect, it } from "vitest";
import { Chess } from "chess.js";
import { chessAt, parseGame, positionStatus } from "./model";

it("detects repetition on the selected route rather than treating an equal FEN as equal history", () => {
  const tree = parseGame("1.Nf3 Nf6 2.Ng1 Ng8 3.Nf3 Nf6 4.Ng1 Ng8 *");
  const position = chessAt(tree, tree.nodes.length - 1);
  expect(position.isThreefoldRepetition()).toBe(true);
  expect(new Chess(position.fen()).isThreefoldRepetition()).toBe(false);
  expect(positionStatus(position)).toBe("Draw available · threefold repetition");
  expect(chessAt(tree, tree.nodes.length - 2).isThreefoldRepetition()).toBe(false);
  const variation = parseGame("1.Nf3 Nf6 2.Ng1 Ng8 (2...d5 3.d4) 3.Nf3 Nf6 4.Ng1 Ng8 *");
  expect(chessAt(variation, variation.nodes.find((n) => n.san === "d4")!.id).isThreefoldRepetition()).toBe(false);
});

it("reports the actual terminal reason and checkmate winner", () => {
  expect(positionStatus(new Chess("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1"))).toBe("Checkmate · White wins");
  expect(positionStatus(new Chess("8/8/8/8/8/6k1/6q1/7K w - - 0 1"))).toBe("Checkmate · Black wins");
  expect(positionStatus(new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"))).toBe("Draw · stalemate");
  expect(positionStatus(new Chess("7k/8/8/8/8/8/8/7K w - - 0 1"))).toBe("Draw · insufficient material");
  expect(positionStatus(new Chess("7k/8/8/8/8/8/8/R6K w - - 100 70"))).toBe("Draw available · fifty-move rule");
});

it("starts a new hypothetical history after a null move while retaining subsequent legal moves", () => {
  const tree = parseGame("1.Nf3 Nf6 2.Ng1 Ng8 3.Nf3 -- 4.Ng1 *");
  const board = chessAt(tree, tree.nodes.length - 1);
  expect(board.history()).toEqual(["Ng1"]);
  expect(board.isThreefoldRepetition()).toBe(false);
});
