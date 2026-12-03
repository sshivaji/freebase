import { parseGame, serializeGame, mainline, type GameTree, type GameRecord } from "./model";
import { mergeAnalyses } from "./editor";
import { gameTitle } from "./maintenance";

// Independently implemented candidate narrowing, informed by ChessFighter's
// utils/merge_pgn.cpp. Initials and opening prefixes never establish identity.
const player = (name: string = "?") => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
export function duplicateBucket(game: Pick<GameRecord, "headers" | "plies">) {
  return JSON.stringify([player(game.headers.White), player(game.headers.Black), (game.headers.Date || "").slice(0, 7), game.plies]);
}
export function duplicateIdentity(tree: GameTree): string | undefined {
  const headers = tree.headers, moves = mainline(tree).map((node) => node.uci);
  const date = headers.Date || "";
  if (!/^[1-9]\d{3}\.(0[1-9]|1[0-2])\.(0[1-9]|[12]\d|3[01])$/.test(date) ||
    [headers.White, headers.Black].some((name) => !name?.trim() || name.trim() === "?") || !moves.length || moves.includes("--")) return;
  return JSON.stringify([player(headers.White), player(headers.Black), date, tree.nodes[0].fen, moves]);
}
export interface DuplicateMember { id: string; revision: number; title: string }
export interface DuplicateGroup { members: DuplicateMember[]; copies: number; moves: number; exact: boolean }
export interface DuplicateScan { groups: DuplicateGroup[]; scanned: number; cancelled: boolean; moreGroups: number }
export interface HeaderConflict { field: string; values: string[]; selected: string }
export interface AnnotationConflict { line: string; comments: string[]; before: string[]; symbols: number[][] }
export interface DuplicatePreview {
  members: DuplicateMember[]; baseId: string; pgn: string; conflicts: HeaderConflict[];
  annotations: AnnotationConflict[]; annotationConflictCount: number; nodes: number;
}
export function canonicalDuplicate(tree: GameTree): string {
  return serializeGame({ ...tree, headers: Object.fromEntries(Object.entries(tree.headers).sort(([a], [b]) => a.localeCompare(b))) });
}
const missing = (field: string, value?: string) => !value?.trim() || value === "?" ||
  (field === "Date" && value.includes("?")) || (field === "Result" && value === "*");

/** Check the complete legal record again at review/commit time. */
export function previewDuplicateMerge(games: GameRecord[], baseId: string, choices: Record<string, string> = {}): DuplicatePreview {
  if (games.length < 2 || games.length > 50 || new Set(games.map((game) => game.id)).size !== games.length)
    throw new Error("Review between 2 and 50 distinct games per merge.");
  if (games.reduce((bytes, game) => bytes + game.pgn.length, 0) > 16 * 1024 * 1024)
    throw new Error("These annotations are too large for one merge. Review fewer copies at a time.");
  const base = games.findIndex((game) => game.id === baseId);
  if (base < 0) throw new Error("Choose a base game from this duplicate group.");
  const trees = games.map((game) => parseGame(game.pgn)), canonical = trees.map(canonicalDuplicate);
  const identity = duplicateIdentity(trees[base]);
  if (!canonical.every((pgn) => pgn === canonical[base]) && (!identity || trees.some((tree) => duplicateIdentity(tree) !== identity)))
    throw new Error("These games do not have matching players, full dates, starting positions and complete mainlines. They were kept unchanged.");
  if (trees.reduce((count, tree) => count + tree.nodes.length, 0) > 15000)
    throw new Error("These games have too many variations for one merge. Review fewer copies at a time.");
  const merged = mergeAnalyses({ tree: trees[base], current: 0, preferred: {} }, trees.filter((_, index) => index !== base)).tree;
  const conflicts: HeaderConflict[] = [];
  for (const field of new Set(trees.flatMap((tree) => Object.keys(tree.headers)))) {
    const values = [...new Set(trees.map((tree) => tree.headers[field]).filter((value): value is string => !missing(field, value)))];
    const selected = !missing(field, trees[base].headers[field]) ? trees[base].headers[field] : values[0] || trees[base].headers[field];
    if (values.length > 1) conflicts.push({ field, values, selected });
    if (choices[field] !== undefined && !values.includes(choices[field])) throw new Error(`Invalid reviewed value for ${field}.`);
    if (choices[field] !== undefined || selected !== undefined) merged.headers[field] = choices[field] ?? selected;
  }
  const annotations: AnnotationConflict[] = [], positions = new Map<string, { line: string; comments: string[]; before: string[]; symbols: number[][] }>();
  for (const tree of trees) {
    const routes = new Map<number, string>([[0, ""]]);
    const labels = new Map<number, string>([[0, "Starting position"]]);
    for (const node of tree.nodes) {
      const route = node.parent === null ? "" : `${routes.get(node.parent)} ${node.uci}`;
      const label = node.parent === null ? "Starting position" : `${node.parent ? labels.get(node.parent) + " " : ""}${node.san}`;
      routes.set(node.id, route); labels.set(node.id, label);
      const entry = positions.get(route) || { line: label, comments: [], before: [], symbols: [] };
      if (node.comment && !entry.comments.includes(node.comment)) entry.comments.push(node.comment);
      if (node.before && !entry.before.includes(node.before)) entry.before.push(node.before);
      if (node.nags.length && !entry.symbols.some((symbols) => JSON.stringify(symbols) === JSON.stringify(node.nags))) entry.symbols.push(node.nags);
      positions.set(route, entry);
    }
  }
  let annotationConflictCount = 0;
  for (const entry of positions.values()) if (entry.comments.length > 1 || entry.before.length > 1 || entry.symbols.length > 1) {
    annotationConflictCount++; if (annotations.length < 100) annotations.push(entry);
  }
  return { members: games.map((game) => ({ id: game.id, revision: game.revision, title: gameTitle(game) })), baseId,
    pgn: serializeGame(merged), conflicts, annotations, annotationConflictCount, nodes: merged.nodes.length };
}
