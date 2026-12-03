import { lineToPosition } from "./editor";
import { chessAt, playMove, positionStatus, type GameTree } from "./model";

export type Side = "w" | "b";
export interface PlaySettings { side: Side; minutes: number; increment: number; engine: string }
export interface PracticePlay {
  tree: GameTree; current: number; start: number; side: Side;
  clocks: Record<Side, number> | null; increment: number; since: number | null;
  phase: "paused" | "playing" | "finished"; message: string;
}
export function newPractice(tree: GameTree, current: number, settings: PlaySettings): PracticePlay {
  if (!Number.isFinite(settings.minutes) || settings.minutes < 0 || settings.minutes > 180 ||
    !Number.isFinite(settings.increment) || settings.increment < 0 || settings.increment > 60)
    throw new Error("Choose up to 180 minutes and up to 60 seconds increment.");
  const copy = lineToPosition(tree, current), start = copy.nodes.length - 1;
  const fen = copy.nodes[start].fen;
  copy.headers = {
    Event: "Freebase practice", Site: "Local browser", Date: new Date().toISOString().slice(0, 10).replaceAll("-", "."), Round: "?",
    White: settings.side === "w" ? "You" : settings.engine, Black: settings.side === "b" ? "You" : settings.engine,
    Result: "*", TimeControl: settings.minutes ? `${Math.round(settings.minutes * 60)}+${settings.increment}` : "-",
    PracticeFromPly: String(start), PracticeFromFEN: fen,
  };
  for (const node of copy.nodes) { node.comment = ""; node.before = ""; node.nags = []; }
  const session: PracticePlay = {
    tree: copy, current: start, start, side: settings.side,
    clocks: settings.minutes ? { w: settings.minutes * 60000, b: settings.minutes * 60000 } : null,
    increment: settings.increment * 1000, since: null, phase: "paused", message: "Ready to play",
  };
  return concludePosition(session);
}
export function clockValues(session: PracticePlay, now: number): Record<Side, number> | null {
  if (!session.clocks) return null;
  const clocks = { ...session.clocks };
  if (session.phase === "playing" && session.since !== null) {
    const turn = session.tree.nodes[session.current].fen.split(" ")[1] as Side;
    clocks[turn] = Math.max(0, clocks[turn] - Math.max(0, now - session.since));
  }
  return clocks;
}
function finish(session: PracticePlay, result: string, message: string, termination: string): PracticePlay {
  return { ...session, since: null, phase: "finished", message,
    tree: { ...session.tree, headers: { ...session.tree.headers, Result: result, Termination: termination } } };
}
function concludePosition(session: PracticePlay): PracticePlay {
  const board = chessAt(session.tree, session.current);
  if (!board.isGameOver()) return session;
  return finish(session, board.isCheckmate() ? (board.turn() === "w" ? "0-1" : "1-0") : "1/2-1/2",
    positionStatus(board).replace("Draw available", "Draw"), "normal");
}
export function checkClock(session: PracticePlay, now: number): PracticePlay {
  if (session.phase !== "playing" || !session.clocks) return session;
  const clocks = clockValues(session, now)!, turn = session.tree.nodes[session.current].fen.split(" ")[1] as Side;
  if (clocks[turn] > 0) return session;
  // A lone king cannot mate even with help. Other timeout outcomes are practice
  // results; this is not an exhaustive FIDE possible-mate adjudicator.
  const opponent = turn === "w" ? "b" : "w";
  const kingOnly = chessAt(session.tree, session.current).board().flat().every((piece) => !piece || piece.color !== opponent || piece.type === "k");
  return finish({ ...session, clocks }, kingOnly ? "1/2-1/2" : turn === "w" ? "0-1" : "1-0",
    `${turn === "w" ? "White" : "Black"} ran out of time${kingOnly ? " · draw (opponent has only a king)" : ` · ${opponent === "w" ? "White" : "Black"} wins`}`, "time forfeit");
}
export function pausePractice(session: PracticePlay, now: number): PracticePlay {
  const checked = checkClock(session, now);
  if (checked.phase !== "playing") return checked;
  return { ...checked, clocks: clockValues(checked, now), since: null, phase: "paused", message: "Paused" };
}
export function resumePractice(session: PracticePlay, now: number): PracticePlay {
  return session.phase === "paused" ? { ...session, phase: "playing", since: now, message: "" } : session;
}
export function practiceMove(session: PracticePlay, move: string, now: number): PracticePlay {
  if (session.phase !== "playing") return session;
  const checked = checkClock(session, now);
  if (checked.phase === "finished") return checked;
  const tree = structuredClone(session.tree), current = playMove(tree, session.current, move.trim());
  const clocks = clockValues(session, now), turn = session.tree.nodes[session.current].fen.split(" ")[1] as Side;
  if (clocks) {
    clocks[turn] += session.increment;
    tree.nodes[current].comment = `[%clk ${pgnClock(clocks[turn])}]`;
  }
  return concludePosition({ ...session, tree, current, clocks, since: now, message: "" });
}
export function resignPractice(session: PracticePlay, now: number): PracticePlay {
  if (session.phase === "finished") return session;
  const checked = checkClock(session, now);
  if (checked.phase === "finished") return checked;
  return finish({ ...checked, clocks: clockValues(checked, now) }, session.side === "w" ? "0-1" : "1-0",
    `${session.side === "w" ? "White" : "Black"} resigned`, "normal");
}
export function pgnClock(ms: number): string {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
export function displayClock(ms: number): string {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
