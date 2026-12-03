import { mainline, parseGame, positionKey, START, type GameRecord } from "./model";
import { loadOpenings, type Opening, type OpeningIndex } from "./openings";
import { openingGroup } from "./report-filters";

/** Prefer the most specific defining position, with deterministic ties. The
 * same rule is used for legal replay and the native main-line position index. */
export function moreSpecific(candidate: Opening, previous?: Opening): boolean {
  return !previous || (candidate.plies || 0) > (previous.plies || 0) ||
    (candidate.plies === previous.plies && (candidate.eco + candidate.name) < (previous.eco + previous.name));
}
export function standardOpening(header: (name: string) => string): boolean {
  const fen = header("FEN");
  return (!header("Variant") || /^(standard|chess|normal)$/i.test(header("Variant"))) &&
    (!fen || fen.trim().split(/\s+/).slice(0, 4).join(" ") === START.split(" ").slice(0, 4).join(" "));
}
export function needsOpening(header: (name: string) => string): boolean {
  return openingGroup(header("ECO")) === "Unclassified" && standardOpening(header);
}
export function classifiedCode(header: (name: string) => string, inferred?: Opening): string {
  const saved = openingGroup(header("ECO"));
  return saved === "Unclassified" ? inferred?.eco || saved : saved;
}
export function classifyMainline(pgn: string, index: OpeningIndex): Opening | undefined {
  const tree = parseGame(pgn);
  if (!standardOpening((name) => tree.headers[name] || "")) return;
  let best: Opening | undefined;
  for (const node of mainline(tree)) {
    const opening = index.get(positionKey(node.fen));
    if (opening && moreSpecific(opening, best)) best = opening;
  }
  return best;
}

/** Revision-bound, bounded cache. Original PGN headers are never rewritten. */
export class GameOpeningClassifier {
  private cache = new Map<string, Opening | undefined>();
  async ready() { return loadOpenings(); }
  game(game: Pick<GameRecord, "id" | "revision" | "headers" | "pgn">, index: OpeningIndex) {
    if (!needsOpening((name) => game.headers[name] || "")) return;
    const key = `${game.id}:${game.revision}`;
    if (this.cache.has(key)) return this.cache.get(key);
    let opening: Opening | undefined;
    try { opening = classifyMainline(game.pgn, index); }
    catch { /* A game that cannot be legally replayed remains unclassified. */ }
    this.cache.set(key, opening);
    if (this.cache.size > 10000) this.cache.delete(this.cache.keys().next().value!);
    return opening;
  }
}

type NamedKey = { words: number[]; opening: Opening };
export type OpeningKeys = Map<number, NamedKey[]>;
export async function openingKeys(index: OpeningIndex, key: (fen: string) => Promise<string>): Promise<OpeningKeys> {
  const keys: OpeningKeys = new Map();
  for (const [fen, opening] of index) {
    const hash = await key(fen + " 0 1");
    const words = [0, 8, 16, 24].map((at) => parseInt(hash.slice(at, at + 8), 16));
    const bucket = keys.get(words[0]) || [];
    bucket.push({ words, opening }); keys.set(words[0], bucket);
  }
  return keys;
}
/** Read existing chess_db entries, checking both halves of the 128-bit key.
 * Ignore annotation variations. A terminal main-line marker still counts. */
export async function classifyPositionIndex(blob: Blob, keys: OpeningKeys, count: number, check: () => void): Promise<(Opening | undefined)[]> {
  const result: (Opening | undefined)[] = Array(count);
  const stride = 24, batch = stride * 131072;
  if (blob.size % stride) throw new Error("Invalid position index for opening classification.");
  for (let start = 0; start < blob.size; start += batch) {
    check();
    const view = new DataView(await blob.slice(start, start + batch).arrayBuffer());
    for (let at = 0; at < view.byteLength; at += stride) {
      if (!(view.getUint16(at + 22) & 4)) continue;
      const bucket = keys.get(view.getUint32(at));
      if (!bucket) continue;
      const game = view.getUint32(at + 16);
      if (game >= count) throw new Error("Invalid game in position index.");
      for (const candidate of bucket) {
        if (candidate.words.slice(1).every((word, j) => word === view.getUint32(at + (j + 1) * 4)) && moreSpecific(candidate.opening, result[game])) result[game] = candidate.opening;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  check();
  return result;
}
