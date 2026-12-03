import { expect, it } from "vitest";
import { parseGame } from "./model";
import { nextTrainingTurn, trainingQuestions, trainingRoute } from "./training";

it("practices the selected branch, skips the opponent and leaves the source intact", () => {
  const tree = parseGame("1.e4 e5 (1...c5 2.Nf3 d6 3.d4) 2.Nf3 Nc6 *"), snapshot = JSON.stringify(tree);
  const e4 = tree.nodes.find((n) => n.san === "e4")!, c5 = tree.nodes.find((n) => n.san === "c5")!;
  const route = trainingRoute(tree, 0, { [e4.id]: c5.id });
  expect(route.map((id) => tree.nodes[id].san)).toEqual(["", "e4", "c5", "Nf3", "d6", "d4"]);
  expect(trainingQuestions(tree, route, "w")).toBe(3);
  expect(trainingQuestions(tree, route, "b")).toBe(2);
  expect(nextTrainingTurn(tree, route, 0, "b")).toBe(1);
  expect(nextTrainingTurn(tree, route, 2, "b")).toBe(3);
  expect(nextTrainingTurn(tree, route, 4, "b")).toBe(5);
  expect(JSON.stringify(tree)).toBe(snapshot);
});

it("handles a black-to-move FEN, underpromotion and an analysis null-move boundary", () => {
  const tree = parseGame('[SetUp "1"]\n[FEN "7k/8/8/8/8/8/p7/7K b - - 0 38"]\n38...a1=N *');
  const route = trainingRoute(tree, 0);
  expect(trainingQuestions(tree, route, "b")).toBe(1);
  expect(nextTrainingTurn(tree, route, 0, "w")).toBe(1);
  expect(tree.nodes[route[1]].uci).toBe("a2a1n");
  const study = parseGame("1.e4 -- 2.d4 *");
  expect(trainingRoute(study, 0).map((id) => study.nodes[id].san)).toEqual(["", "e4"]);
  expect(trainingQuestions(study, trainingRoute(study, 2), "w")).toBe(1);
});
