import { chessAt, pathTo, type GameTree } from "../src/model";

export function sharePosition(tree: GameTree, current: number) {
  const trail = pathTo(tree, current);
  const opening: string[][] = [];
  const notes = new Map<number, {path: string; text: string; nags: number[]}>();
  function visit(id: number, path: string[]) {
    const node = tree.nodes[id];
    const text = [node.before, node.comment].filter(Boolean).join("\n\n").slice(0, 1100);
    if (notes.size < 32 && (text || node.nags.length)) {
      notes.set(id, { path: path.join(" "), text, nags: node.nags.slice(0, 12) });
    }
    const children = path.length === 12 ? [] : node.children.filter(child => tree.nodes[child].san !== "--");
    if (!children.length && path.length) opening.push(path);
    for (const child of children) {
      if (opening.length >= 6) break;
      visit(child, [...path, tree.nodes[child].uci]);
    }
  }
  visit(current, []);
  return {
    fen: chessAt(tree, current).fen(),
    history: trail.length <= 240 && trail.every(node => node.san !== "--")
      ? { fen: tree.nodes[0].fen, moves: trail.map(node => node.uci) } : undefined,
    title: tree.headers.Event === "?" ? "Chesswizard analysis board" : tree.headers.Event?.slice(0, 140),
    prepared: opening[0]?.[0], opening, notes: [...notes.values()],
  };
}
