import type { Search } from "./model";
import { gameYear, openingGroup, playerNameKey, playerNames } from "./report-filters";
import { gameSortValue } from "./game-sort";
import type { Opening } from "./openings";

export type PreparationColor = "white" | "black";
export type Period = "all" | "earlier" | "recent" | "undated";
export interface PreparationRequest {
  db: string;
  search?: Search;
  splitYear: number;
}
export interface ScoreCount { games: number; wins: number; draws: number; losses: number; unfinished: number }
export type PeriodCounts = Record<Period, ScoreCount>;
export interface PreparationRow {
  color: PreparationColor;
  eco: string;
  name: string;
  codes?: string[];
  periods: PeriodCounts;
  latest?: { id: string; date: string; white: string; black: string; result: string };
}
export interface PreparationReport {
  games: number;
  inferred: number;
  splitYear: number;
  totals: Record<PreparationColor, PeriodCounts>;
  rows: PreparationRow[];
}
const emptyScore = (): ScoreCount => ({ games: 0, wins: 0, draws: 0, losses: 0, unfinished: 0 });
const emptyPeriods = (): PeriodCounts => ({ all: emptyScore(), earlier: emptyScore(), recent: emptyScore(), undated: emptyScore() });
export const finishedGames = (count: ScoreCount) => count.wins + count.draws + count.losses;
export const scorePercent = (count: ScoreCount) => finishedGames(count) ? (count.wins + count.draws / 2) * 100 / finishedGames(count) : undefined;
export const frequencyPercent = (count: ScoreCount, total: ScoreCount) => total.games ? count.games * 100 / total.games : undefined;

/** Aggregate headers and optional classifications from main-line positions.
 * No engine advice or causal conclusions are inferred from game results.
 * Position restrictions are applied by the database's transposition index.
 */
export class Preparation {
  private names: Set<string>;
  private report: PreparationReport;
  private rows = new Map<string, PreparationRow>();
  constructor(private request: PreparationRequest) {
    if (!Number.isInteger(request.splitYear) || request.splitYear < 2 || request.splitYear > 9999)
      throw new Error("Choose a valid comparison year.");
    for (const key of ["yearFrom", "yearTo"] as const) {
      const year = request.search?.[key];
      if (year !== undefined && (!Number.isInteger(year) || year < 1 || year > 9999)) throw new Error("Choose valid years.");
    }
    if ((request.search?.yearFrom ?? 0) > (request.search?.yearTo ?? 9999)) throw new Error("The start year must not follow the end year.");
    this.names = new Set(playerNames(request.search?.playerNames || []).map(playerNameKey));
    this.report = { games: 0, inferred: 0, splitYear: request.splitYear, totals: { white: emptyPeriods(), black: emptyPeriods() }, rows: [] };
  }
  add(header: (name: string) => string, id: string, inferred?: Opening) {
    const white = header("White") || "?", black = header("Black") || "?";
    const isWhite = this.names.has(playerNameKey(white)), isBlack = this.names.has(playerNameKey(black));
    if (this.names.size && isWhite && isBlack) throw new Error(`The selected names appear as opponents (${white} — ${black}). Review the player aliases before combining them.`);
    const color: PreparationColor = this.names.size ? (isWhite ? "white" : "black") : "white";
    if (this.names.size && !(isWhite || isBlack)) return;
    const requestedColor = this.request.search?.playerColor;
    if (this.names.size && requestedColor && requestedColor !== "both" && color !== requestedColor) return;
    const saved = openingGroup(header("ECO"));
    const derived = saved === "Unclassified" ? inferred : undefined;
    const eco = derived?.eco || saved, date = header("Date"), year = gameYear(date);
    const period: Period = year === undefined ? "undated" : year < this.request.splitYear ? "earlier" : "recent";
    const key = color + eco, row = this.rows.get(key) || { color, eco, name: "", periods: emptyPeriods() };
    // Keep a representative label, not a concatenation of every variation name.
    const result = header("Result");
    const outcome = result === "1/2-1/2" ? "draws" : result === (color === "white" ? "1-0" : "0-1") ? "wins"
      : result === "1-0" || result === "0-1" ? "losses" : "unfinished";
    for (const counts of [row.periods.all, row.periods[period], this.report.totals[color].all, this.report.totals[color][period]]) {
      counts.games++; counts[outcome]++;
    }
    const dateOrder = (value: string) => Number(gameSortValue("date", value)) || (gameYear(value) || 0) * 10000;
    if (!row.latest || dateOrder(date) > dateOrder(row.latest.date)) {
      row.latest = { id, date, white, black, result };
      row.name = derived?.name || header("Opening") || "";
    }
    this.rows.set(key, row);
    this.report.games++;
    if (derived) this.report.inferred++;
  }
  result(): PreparationReport {
    return { ...this.report, rows: [...this.rows.values()].sort((a, b) => b.periods.all.games - a.periods.all.games || a.eco.localeCompare(b.eco) || a.color.localeCompare(b.color)) };
  }
}

/** The same filters drive report counts, the game list, and the position tree. */
export function preparationDrilldown(search: Search, splitYear: number, row?: Pick<PreparationRow, "eco" | "color" | "codes">, period: Period = "all"): Search {
  if (period === "undated") throw new Error("Use the all-games view to inspect undated games.");
  return { ...search,
    ...(row ? { openingCodes: row.codes || [row.eco], ...(search.playerNames?.length ? { playerColor: row.color } : {}) } : {}),
    ...(period === "earlier" ? { yearTo: Math.min(search.yearTo ?? 9999, splitYear - 1) } : {}),
    ...(period === "recent" ? { yearFrom: Math.max(search.yearFrom ?? 1, splitYear) } : {}),
  };
}

/** A compact overview; each family's drilldown is the union of its ECO groups. */
export function preparationFamilies(rows: PreparationRow[], names: Record<string, string>): PreparationRow[] {
  const groups = new Map<string, PreparationRow>();
  for (const row of rows) {
    const name = (names[row.eco] || row.name || row.eco).split(":")[0].trim();
    const key = row.color + ":" + name;
    let group = groups.get(key);
    if (!group) {
      group = { color: row.color, eco: row.eco, name, codes: [], periods: emptyPeriods() };
      groups.set(key, group);
    }
    group.codes!.push(row.eco);
    for (const period of ["all", "earlier", "recent", "undated"] as const)
      for (const field of ["games", "wins", "draws", "losses", "unfinished"] as const)
        group.periods[period][field] += row.periods[period][field];
    if (row.latest && (!group.latest || Number(gameSortValue("date", row.latest.date)) > Number(gameSortValue("date", group.latest.date)))) group.latest = row.latest;
  }
  return [...groups.values()];
}
