import { type GameTree, type MoveNode, pathTo, playMove, positionKey, serializeGame } from "./model";

export interface EditSnapshot {
  tree: GameTree;
  current: number;
  preferred: Record<number, number>;
}
export interface EditState extends EditSnapshot {
  dirty: boolean;
  undo?: EditSnapshot[];
  redo?: EditSnapshot[];
  cleanTree?: GameTree;
}
const snapshot = ({ tree, current, preferred }: EditSnapshot): EditSnapshot => ({ tree, current, preferred });
const sameTree = (a: GameTree, b: GameTree) => a === b || serializeGame(a) === serializeGame(b);

export interface EditHistoryLimits { edits: number; bytes: number }
export const DEFAULT_EDIT_HISTORY: EditHistoryLimits = { edits: 500, bytes: 32 * 1024 * 1024 };
export const EDIT_HISTORY_COUNTS = [100, 250, 500, 1000, 2000];
export const EDIT_HISTORY_MEMORY = [8, 16, 32, 64];
export function savedEditHistoryLimits(): EditHistoryLimits {
  try {
    const value = JSON.parse(localStorage.getItem("freebase.editHistory") || "null");
    if (value && EDIT_HISTORY_COUNTS.includes(value.edits) && EDIT_HISTORY_MEMORY.includes(value.bytes / 1024 / 1024))
      return { edits: value.edits, bytes: value.bytes };
  } catch { /* Optional preference. */ }
  return { ...DEFAULT_EDIT_HISTORY };
}
export function saveEditHistoryLimits(limits: EditHistoryLimits) {
  try { localStorage.setItem("freebase.editHistory", JSON.stringify(limits)); } catch { /* Optional preference. */ }
}

// Trees in edit snapshots are immutable. Cache their estimated retained size
// without allocating another PGN or keeping trees alive after history eviction.
const treeBytes = new WeakMap<GameTree, number>();
function estimatedTreeBytes(tree: GameTree): number {
  const cached = treeBytes.get(tree);
  if (cached !== undefined) return cached;
  let bytes = 256;
  for (const [key, value] of Object.entries(tree.headers)) bytes += 64 + 2 * (key.length + value.length);
  for (const node of tree.nodes)
    bytes += 256 + 2 * (node.fen.length + node.san.length + node.uci.length + node.comment.length + node.before.length)
      + 8 * (node.children.length + node.nags.length);
  treeBytes.set(tree, bytes);
  return bytes;
}

/** One count/memory budget for Undo and Redo together; retain nearby edits. */
export function boundEditHistory(undo: EditSnapshot[], redo: EditSnapshot[], limits = DEFAULT_EDIT_HISTORY) {
  const references = new Map<GameTree, number>();
  let bytes = 0, u = 0, r = 0;
  const overhead = (s: EditSnapshot) => 128 + 32 * Object.keys(s.preferred).length;
  for (const entry of [...undo, ...redo]) {
    const count = references.get(entry.tree) || 0;
    if (!count) bytes += estimatedTreeBytes(entry.tree);
    references.set(entry.tree, count + 1);
    bytes += overhead(entry);
  }
  while (undo.length - u + redo.length - r > limits.edits || bytes > limits.bytes) {
    const entry = undo.length - u >= redo.length - r ? undo[u++] : redo[r++];
    if (!entry) break;
    const count = references.get(entry.tree)! - 1;
    references.set(entry.tree, count);
    bytes -= overhead(entry);
    if (!count) bytes -= estimatedTreeBytes(entry.tree);
  }
  return { undo: undo.slice(u), redo: redo.slice(r) };
}

/** Replay is not an edit. Keep immutable tree snapshots, never database revisions. */
export function rememberEdit<T extends EditState>(before: T, after: T, limits = DEFAULT_EDIT_HISTORY): T {
  if (sameTree(before.tree, after.tree)) return { ...after, tree: before.tree, dirty: before.dirty };
  return {
    ...after,
    cleanTree: before.cleanTree || (!before.dirty ? before.tree : undefined),
    ...boundEditHistory([...(before.undo || []), snapshot(before)], [], limits),
    dirty: true,
  };
}
export function restoreEdit<T extends EditState>(state: T, direction: "undo" | "redo", limits = DEFAULT_EDIT_HISTORY): T {
  const history = state[direction] || [];
  const target = history.at(-1);
  if (!target) return state;
  const opposite = direction === "undo" ? "redo" : "undo";
  const histories = { undo: state.undo || [], redo: state.redo || [],
    [direction]: history.slice(0, -1),
    [opposite]: [...(state[opposite] || []), snapshot(state)] };
  return {
    ...state, ...target,
    ...boundEditHistory(histories.undo, histories.redo, limits),
    dirty: !state.cleanTree || !sameTree(target.tree, state.cleanTree),
  };
}

/** Remove unreachable nodes and remap the cursor; stale node IDs must not enter indexes. */
function compact(tree: GameTree, current: number, root = 0): EditSnapshot {
  const nodes: MoveNode[] = [], ids = new Map<number, number>();
  const stack: { old: number; parent: number | null }[] = [{ old: root, parent: null }];
  while (stack.length) {
    const { old, parent } = stack.pop()!;
    const id = nodes.length, n = tree.nodes[old];
    ids.set(old, id);
    nodes.push({ ...n, id, parent, children: [] });
    if (parent !== null) nodes[parent].children.push(id);
    for (const child of [...n.children].reverse()) stack.push({ old: child, parent: id });
  }
  while (!ids.has(current)) current = tree.nodes[current].parent ?? 0;
  const selected = ids.get(current)!;
  const preferred: Record<number, number> = {};
  let id = selected;
  while (nodes[id].parent !== null) {
    const parent = nodes[id].parent!;
    preferred[parent] = id;
    id = parent;
  }
  return { tree: { ...tree, nodes }, current: selected, preferred };
}

/** A clipboard line ends exactly at the displayed position, including its route. */
export function lineToPosition(tree: GameTree, current: number): GameTree {
  const route = [tree.nodes[0], ...pathTo(tree, current)];
  const nodes = route.map((node, id) => ({ ...structuredClone(node), id,
    parent: id ? id - 1 : null, children: id + 1 < route.length ? [id + 1] : [] }));
  const headers = { ...tree.headers, Result: "*" };
  if ("PlyCount" in headers) headers.PlyCount = String(nodes.length - 1);
  return { headers, nodes };
}

export type TreeEdit = "promote" | "deleteMove" | "truncate" | "removePrevious" | "removeVariations" | "removeComments" | "removeSymbols" | "variationUp" | "variationDown";
export function editTree(state: EditSnapshot, action: TreeEdit): EditSnapshot {
  const tree = structuredClone(state.tree), n = tree.nodes[state.current];
  if (action === "removePrevious" && state.current) {
    tree.headers.SetUp = "1";
    tree.headers.FEN = n.fen;
    for (const header of ["ECO", "Opening", "Variation", "SubVariation", "PlyCount"]) delete tree.headers[header];
    n.san = ""; n.uci = ""; n.before = ""; n.nags = [];
    return compact(tree, state.current, state.current);
  }
  if (action === "promote") {
    let id = state.current;
    while (tree.nodes[id].parent !== null) {
      const parent = tree.nodes[tree.nodes[id].parent!];
      parent.children = [id, ...parent.children.filter((c) => c !== id)];
      id = parent.id;
    }
  } else if (action === "deleteMove" && n.parent !== null) {
    const parent = tree.nodes[n.parent];
    parent.children = parent.children.filter((id) => id !== n.id);
  } else if (action === "truncate") n.children = [];
  else if (action === "removeVariations") tree.nodes.forEach((n) => { n.children = n.children.slice(0, 1); });
  else if (action === "removeComments") tree.nodes.forEach((n) => { n.comment = ""; n.before = ""; });
  else if (action === "removeSymbols") tree.nodes.forEach((n) => { n.nags = []; });
  else if (action === "variationUp" || action === "variationDown") {
    let branch = n;
    while (branch.parent !== null) {
      const parent = tree.nodes[branch.parent];
      if (parent.children.length > 1) {
        const index = parent.children.indexOf(branch.id);
        const target = index + (action === "variationUp" ? -1 : 1);
        if (target >= 0 && target < parent.children.length)
          [parent.children[index], parent.children[target]] = [parent.children[target], parent.children[index]];
        break;
      }
      branch = parent;
    }
  }
  return compact(tree, state.current);
}

const joinComment = (a: string, b: string) => !b || a === b || a.split("\n").includes(b) ? a : [a, b].filter(Boolean).join("\n");

/** Merge only from an identical position. Do not join unrelated transpositions/branches. */
export function mergeAnalysis(target: EditSnapshot, source: GameTree): EditSnapshot {
  return mergeAnalyses(target, [source]);
}

/** One reversible merge, even when combining several source games. */
export function mergeAnalyses(target: EditSnapshot, sources: GameTree[]): EditSnapshot {
  const tree = structuredClone(target.tree);
  for (const source of sources) {
    const root = positionKey(source.nodes[0].fen);
    const at = positionKey(tree.nodes[target.current].fen) === root ? target.current
      : positionKey(tree.nodes[0].fen) === root ? 0 : -1;
    if (at < 0) throw new Error("The pasted game must start at the displayed position or at this game's starting position. Paste a FEN-based PGN to merge analysis from here.");
    const stack = [{ from: 0, to: at }];
    while (stack.length) {
      const { from, to } = stack.pop()!;
      const a = tree.nodes[to], b = source.nodes[from];
      a.comment = joinComment(a.comment, b.comment);
      a.before = joinComment(a.before, b.before);
      a.nags = [...new Set([...a.nags, ...b.nags])];
      // Create siblings in source order before traversing descendants.
      for (const child of b.children) {
        const move = source.nodes[child];
        const next = playMove(tree, to, move.san === "--" ? "--" : move.uci);
        stack.push({ from: child, to: next });
      }
    }
  }
  return { ...target, tree };
}
