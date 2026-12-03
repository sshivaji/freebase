import type { GameRecord } from "./model";

/** Explicit recovery records; inactive native rows alone are never Trash. */
export interface TrashEntry {
  id: string;
  db: string;
  deletedAt: number;
  kind: "deleted" | "merge";
  games: GameRecord[];
  replacement?: { id: string; revision: number };
}
export interface TrashSummary {
  id: string;
  deletedAt: number;
  kind: TrashEntry["kind"];
  count: number;
  titles: string[];
}
export interface MaintenanceChange {
  db: string;
  requestId?: number;
  remove?: GameRecord[];
  restore?: GameRecord[];
  purge?: GameRecord[];
  append?: string;
  trash?: TrashEntry[];
  consume?: string[];
  allowReferenceMaintenance?: boolean;
}
export const maintenanceConflict = "These games changed in another tab. Refresh and review them again.";
export const gameTitle = (game: Pick<GameRecord, "headers">) =>
  `${game.headers.White || "?"} — ${game.headers.Black || "?"}, ${game.headers.Date || "????.??.??"}`;
export function trashEntry(db: string, games: GameRecord[], kind: TrashEntry["kind"] = "deleted"): TrashEntry {
  return { id: crypto.randomUUID(), db, deletedAt: Date.now(), kind, games };
}
export function trashSummary(entry: TrashEntry): TrashSummary {
  return { id: entry.id, deletedAt: entry.deletedAt, kind: entry.kind, count: entry.games.length,
    titles: entry.games.slice(0, 3).map(gameTitle) };
}
