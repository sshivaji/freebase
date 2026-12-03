import type { GameTree } from "./model";

export type TrainingSide = "w" | "b" | "both";

/** Follow the replay choices already made by the reader, then the main line.
 * Null moves are analysis devices and cannot be submitted as chess moves. */
export function trainingRoute(tree: GameTree, start: number, preferred: Record<number, number> = {}): number[] {
  if (!tree.nodes[start]) return [];
  const route = [start], seen = new Set(route);
  for (;;) {
    const current = tree.nodes[route.at(-1)!], selected = preferred[current.id];
    const next = current.children.includes(selected) ? selected : current.children[0];
    if (next === undefined || seen.has(next) || tree.nodes[next].san === "--") break;
    route.push(next); seen.add(next);
  }
  return route;
}

export function nextTrainingTurn(tree: GameTree, route: number[], from: number, side: TrainingSide): number {
  let at = Math.max(0, from);
  while (at < route.length - 1 && side !== "both" && tree.nodes[route[at]].fen.split(" ")[1] !== side) at++;
  return at;
}

export function trainingQuestions(tree: GameTree, route: number[], side: TrainingSide): number {
  return route.slice(0, -1).filter((id) => side === "both" || tree.nodes[id].fen.split(" ")[1] === side).length;
}
