import { chessAt, moveLabel, pathTo, type GameTree } from "./model";

const uci = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export function boardContext(tree: GameTree, id: number, title?: string) {
  const trail = pathTo(tree, id);
  const opening: string[][] = [];
  const notes: { path: string; text: string; nags: number[] }[] = [];
  function visit(at: number, path: string[]) {
    const node = tree.nodes[at];
    const text = [node.before, node.comment].filter(Boolean).join("\n\n").slice(0, 850);
    if (notes.length < 32 && (text || node.nags.length)) {
      notes.push({path: path.join(" "), text, nags: node.nags.slice(0, 12)});
    }
    const children = path.length === 12 ? [] : node.children.filter(child => uci.test(tree.nodes[child].uci));
    if (!children.length && path.length) opening.push(path);
    for (const child of children) {
      if (opening.length === 6) break;
      visit(child, [...path, tree.nodes[child].uci]);
    }
  }
  visit(id, []);
  return {
    fen: chessAt(tree, id).fen(),
    history: trail.length <= 240 && trail.every(move => uci.test(move.uci))
      ? {fen: tree.nodes[0].fen, moves: trail.map(move => move.uci)} : undefined,
    title: title?.slice(0, 140) || tree.headers.Event?.slice(0, 140),
    chapter: title ? chapterName(tree).slice(0, 140) : undefined,
    opening, notes, prepared: opening[0]?.[0],
  };
}

export function chapterName(tree: Pick<GameTree, "headers">, fallback = "Analysis") {
  const {ChapterName, Event, White, Black} = tree.headers;
  return ChapterName?.trim() || (Event && Event !== "?" && Event !== "Casual game" ? Event
    : White && Black && White !== "?" && Black !== "?" ? `${White} – ${Black}` : fallback);
}

export function buildPositionLabel(tree: GameTree, node: number) {
  return node ? `after ${moveLabel(tree, node)}` : "from the starting position";
}

export function bridgeEvent(name: string, detail?: unknown) {
  document.dispatchEvent(new CustomEvent(name, {detail: detail === undefined ? undefined : JSON.stringify(detail)}));
}
