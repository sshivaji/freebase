import { Chess } from "chess.js";

export interface ChessDbMove { uci: string; san: string; scoreWhite: number | null; rank: number | null }
export interface ChessDbResult { status: "ok" | "unknown" | "checkmate" | "stalemate"; moves: ChessDbMove[] }
export interface ChessDbAnswer { result: ChessDbResult; savedAt: number; cached: boolean; }
const ENDPOINT = "https://www.chessdb.cn/cdb.php";
const cache = new Map<string, ChessDbAnswer>();
let blockedUntil = 0;

/** CDB queryall scores describe moves from the queried side's perspective.
 * The service also uses distance-encoded scores for mates and tablebase outcomes;
 * these are not hundreds of pawns, nor does DTZ mean distance to mate.
 * Contract: https://github.com/noobpwnftw/chessdb/blob/master/web/cdb.php
 */
export function chessDbEvaluation(score: number | null): { label: string; detail: string } {
  if (score === null) return { label: "—", detail: "Evaluation unavailable" };
  const magnitude = Math.abs(score), side = score > 0 ? "White" : "Black";
  if (magnitude > 25000) return { label: `${side} mates`, detail: "ChessDB mating outcome; no mate distance inferred." };
  if (magnitude > 20000) return { label: `${side} wins`, detail: "ChessDB tablebase outcome. Repetition history is not included." };
  if (magnitude > 10000) return { label: `${side} win*`, detail: "ChessDB win without the 50-move rule; the rule-aware outcome is drawn or uncertain. Check the endgame tablebase." };
  return { label: `${score >= 0 ? "+" : ""}${(score / 100).toFixed(2)}`, detail: "ChessDB evaluation in pawns. Positive favors White; negative favors Black." };
}

export function readChessDbResponse(fen: string, response: unknown): ChessDbResult {
  const board = new Chess(fen), data = response as Record<string, unknown> | null;
  if (!data || typeof data !== "object") throw new Error("ChessDB returned an incomplete response.");
  if (data.status === "unknown") return { status: "unknown", moves: [] };
  if (data.status === "checkmate" || data.status === "stalemate") {
    if (data.status === "checkmate" ? !board.isCheckmate() : !board.isStalemate()) throw new Error("ChessDB returned an outcome for a different position.");
    return { status: data.status, moves: [] };
  }
  if (data.status === "invalid board") throw new Error("ChessDB does not support this position.");
  if (data.status !== "ok" || !Array.isArray(data.moves)) throw new Error("ChessDB returned an unavailable or incomplete result. Try again later.");
  const legal = new Map(board.moves({ verbose: true }).map(m => [m.from + m.to + (m.promotion || ""), m.san]));
  const seen = new Set<string>();
  const moves = data.moves.map((entry): ChessDbMove => {
    const move = entry as Record<string, unknown> | null;
    if (!move || typeof move.uci !== "string" || !legal.has(move.uci) || seen.has(move.uci)) throw new Error("ChessDB returned an invalid or repeated move.");
    seen.add(move.uci);
    const value = move.score;
    if (value !== "??" && (typeof value !== "number" || !Number.isSafeInteger(value) || Math.abs(value) > 30000)) throw new Error("ChessDB returned an invalid evaluation.");
    return { uci: move.uci, san: legal.get(move.uci)!, scoreWhite: value === "??" ? null : (value as number) * (board.turn() === "w" ? 1 : -1),
      rank: typeof move.rank === "number" && [0, 1, 2].includes(move.rank) ? move.rank : null };
  });
  return { status: "ok", moves }; // Preserve the provider's order, including when Black is to move.
}

function checkAbort(signal?: AbortSignal) { if (signal?.aborted) throw new DOMException("Lookup cancelled", "AbortError"); }
function rateLimit(response: Response) {
  const retry = response.headers.get("Retry-After"), seconds = retry ? Number(retry) : NaN;
  const delay = Number.isFinite(seconds) ? seconds * 1000 : retry ? Date.parse(retry) - Date.now() : 0;
  blockedUntil = Date.now() + Math.max(60000, Number.isFinite(delay) ? delay : 0);
  return new Error("ChessDB requested a pause. Please retry in a minute or later.");
}

/** Only the selected, visible book tab calls this. Bounded session cache avoids
 * duplicate lookups while replaying; preserve clocks for endgame outcomes. */
export async function lookupChessDb(fen: string, { signal, refresh = false }: { signal?: AbortSignal; refresh?: boolean } = {}): Promise<ChessDbAnswer> {
  const board = new Chess(fen), key = board.fen();
  checkAbort(signal);
  if (board.isCheckmate() || board.isStalemate()) return { result: { status: board.isCheckmate() ? "checkmate" : "stalemate", moves: [] }, savedAt: Date.now(), cached: false };
  const hit = cache.get(key);
  if (!refresh && hit && Date.now() - hit.savedAt < 10 * 60 * 1000) return { ...hit, cached: true };
  if (blockedUntil > Date.now()) throw new Error(`ChessDB requested a pause. Retry in ${Math.ceil((blockedUntil - Date.now()) / 1000)} seconds.`);
  const controller = new AbortController(), abort = () => controller.abort();
  let timedOut = false;
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 20000);
  try {
    // learn=0 suppresses already evaluated alternatives in CDB's implementation.
    // Normal automatic learning returns all known moves, not only top-ranked ones.
    const params = new URLSearchParams({ action: "queryall", board: key, json: "1", showall: "0", learn: "1" });
    const response = await fetch(`${ENDPOINT}?${params}`, { signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer" });
    if (response.status === 429) throw rateLimit(response);
    if (!response.ok) throw new Error(`ChessDB is unavailable (${response.status}). Try again later.`);
    const body = await response.text();
    if (body.length > 256000) throw new Error("ChessDB returned an unexpectedly large response.");
    let data: unknown;
    try { data = JSON.parse(body.replace(/\0+$/, "")); }
    catch { throw new Error("ChessDB returned an unreadable response. Try again later."); }
    if ((data as { status?: string } | null)?.status === "rate limit exceeded") throw rateLimit(response);
    const result = readChessDbResponse(key, data);
    checkAbort(signal);
    const answer = { result, savedAt: Date.now(), cached: false };
    cache.delete(key); cache.set(key, answer);
    if (cache.size > 256) cache.delete(cache.keys().next().value!);
    return answer;
  } catch (error) {
    checkAbort(signal);
    if (timedOut) throw new Error("ChessDB timed out. Please retry.");
    if (error instanceof TypeError) throw new Error("Cannot reach ChessDB. Check your connection or use another book source.");
    throw error;
  } finally { clearTimeout(timeout); signal?.removeEventListener("abort", abort); }
}

