import { pathTo, type GameTree } from "./model";

export const RESUME_GAME_KEY = "freebase.resume-game.v1";
/** A bookmark into a saved game, not a copy of its contents or edit history. */
export interface GameBookmark {
  db: string;
  game: string;
  root: string;
  path: string[];
  continuation: string[];
}

export function bookmarkPosition(tree: GameTree, current: number, preferred: Record<number, number>) {
  const continuation: string[] = [];
  let at = 0;
  while (tree.nodes[at].children.length) {
    const child = preferred[at] ?? tree.nodes[at].children[0];
    if (!tree.nodes[at].children.includes(child)) break;
    continuation.push(tree.nodes[child].uci || "--");
    at = child;
  }
  return { root: tree.nodes[0].fen, path: pathTo(tree, current).map((n) => n.uci || "--"), continuation };
}

/** Move paths survive reordered node IDs; removed lines stop at their ancestor. */
export function restoreBookmarkPosition(tree: GameTree, bookmark: GameBookmark) {
  const preferred: Record<number, number> = {};
  if (tree.nodes[0].fen !== bookmark.root) return { current: 0, preferred, changed: true };
  const childAt = (at: number, uci: string) => tree.nodes[at].children.find((id) => (tree.nodes[id].uci || "--") === uci);
  let at = 0;
  for (const uci of bookmark.continuation) {
    const child = childAt(at, uci);
    if (child === undefined) break;
    preferred[at] = child;
    at = child;
  }
  let current = 0, matched = 0;
  for (const uci of bookmark.path) {
    const child = childAt(current, uci);
    if (child === undefined) break;
    preferred[current] = child;
    current = child;
    matched++;
  }
  return { current, preferred, changed: matched !== bookmark.path.length };
}

export function readGameBookmark(): GameBookmark | null {
  try {
    const value = JSON.parse(localStorage.getItem(RESUME_GAME_KEY) || "null");
    const moves = (p: unknown): p is string[] => Array.isArray(p) && p.length <= 20000 &&
      p.every((move) => typeof move === "string" && /^(?:[a-h][1-8][a-h][1-8][qrbn]?|--)$/.test(move));
    if (!value || typeof value.db !== "string" || !value.db || value.db.length > 200 ||
        typeof value.game !== "string" || !value.game || value.game.length > 200 ||
        typeof value.root !== "string" || !value.root || value.root.length > 200 ||
        !moves(value.path) || !moves(value.continuation)) return null;
    return { db: value.db, game: value.game, root: value.root, path: value.path, continuation: value.continuation };
  } catch { return null; }
}

export function saveGameBookmark(bookmark: GameBookmark | null): boolean {
  try {
    if (bookmark) localStorage.setItem(RESUME_GAME_KEY, JSON.stringify(bookmark));
    else localStorage.removeItem(RESUME_GAME_KEY);
    return true;
  } catch { return false; }
}
