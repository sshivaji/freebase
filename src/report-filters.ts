/** Exact, explicit identities for preparation. Never infer aliases from initials. */
export interface ReportSearch {
  playerNames?: string[];
  playerColor?: "white" | "black" | "both";
  yearFrom?: number;
  yearTo?: number;
  ecoGroup?: string;
  /** Effective ECO: saved tag, or classification from main-line positions. */
  openingCodes?: string[];
}
export const playerNameKey = (name: string) => name.trim().toLowerCase();
export function playerNames(names: string[]): string[] {
  return [...new Map(names.map((name) => [playerNameKey(name), name.trim()])).values()].filter(Boolean);
}
export function gameYear(date: string): number | undefined {
  const match = /^(\d{4})(?:[.-]|$)/.exec(date);
  const year = match ? Number(match[1]) : 0;
  return year > 0 ? year : undefined;
}
export const openingGroup = (eco: string) => /^[A-E]\d{2}$/i.test(eco.trim()) ? eco.trim().toUpperCase() : "Unclassified";
export function yearMatches(date: string, q: ReportSearch): boolean {
  if (q.yearFrom === undefined && q.yearTo === undefined) return true;
  const year = gameYear(date);
  return year !== undefined && (q.yearFrom === undefined || year >= q.yearFrom) && (q.yearTo === undefined || year <= q.yearTo);
}
export function reportHeaderMatches(header: (name: string) => string, q: ReportSearch): boolean {
  if (q.playerNames?.length) {
    const names = new Set(q.playerNames.map(playerNameKey));
    if (!((q.playerColor !== "black" && names.has(playerNameKey(header("White")))) ||
          (q.playerColor !== "white" && names.has(playerNameKey(header("Black")))))) return false;
  }
  return yearMatches(header("Date"), q) && (!q.ecoGroup || openingGroup(header("ECO")) === q.ecoGroup);
}
