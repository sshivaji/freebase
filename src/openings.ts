import { type GameTree, pathTo } from "./model";
export interface Opening { eco: string; name: string; plies?: number }
export type OpeningIndex = Map<string, Opening>;
let pending: Promise<OpeningIndex> | undefined;
export function loadOpenings(): Promise<OpeningIndex> {
  if (!pending) pending = fetch(import.meta.env.BASE_URL + "openings/names.json").then(async (response) => {
    if (!response.ok) throw new Error("Opening names are unavailable.");
    const data = await response.json();
    if (data.version !== 1 || !Array.isArray(data.entries)) throw new Error("Invalid opening-name table.");
    return new Map<string, Opening>(data.entries.map(([fen, eco, name, plies]: [string, string, string, number?]) => [fen, { eco, name, plies }]));
  }).catch((error) => { pending = undefined; throw error; });
  return pending;
}

/** The closest named ancestor on this exact branch, including transpositions. */
export function classifyOpening(tree: GameTree, current: number, index: OpeningIndex): Opening | undefined {
  const path = [tree.nodes[0], ...pathTo(tree, current)];
  for (let i = path.length - 1; i >= 0; i--) {
    // GameTree FENs come from legal chess.js replay, with canonical en-passant rights.
    const match = index.get(path[i].fen.split(" ").slice(0, 4).join(" "));
    if (match) return match;
  }
}
