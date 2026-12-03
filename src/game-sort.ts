export const gameColumns = [
  { key: "white", label: "White", header: "White", first: "asc" },
  { key: "whiteElo", label: "White Elo", header: "WhiteElo", first: "desc" },
  { key: "black", label: "Black", header: "Black", first: "asc" },
  { key: "blackElo", label: "Black Elo", header: "BlackElo", first: "desc" },
  { key: "result", label: "Result", header: "Result", first: "desc" },
  { key: "event", label: "Event", header: "Event", first: "asc" },
  { key: "date", label: "Date", header: "Date", first: "desc" },
  { key: "eco", label: "ECO", header: "ECO", first: "asc" },
] as const;

export interface GameSort {
  column: typeof gameColumns[number]["key"];
  direction: "asc" | "desc";
}
export type SortValue = string | number | null;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Compute once per dictionary value / record, not for every comparison. */
export function gameSortValue(column: GameSort["column"], raw = ""): SortValue {
  const value = raw.trim();
  if (!value || value === "?" || value === "*") return null;
  if (column === "whiteElo" || column === "blackElo") {
    const elo = Number(value);
    return Number.isFinite(elo) && elo > 0 ? elo : null;
  }
  if (column === "date") {
    // Partial dates retain their known year/month; do not invent a current date.
    const date = /^(\d{4})[.-](\d{2}|\?\?)[.-](\d{2}|\?\?)$/.exec(value);
    if (!date || Number(date[1]) === 0) return null;
    return Number(date[1]) * 10000 + (Number(date[2]) || 0) * 100 + (Number(date[3]) || 0);
  }
  if (column === "result")
    return value === "1-0" ? 2 : value === "1/2-1/2" ? 1 : value === "0-1" ? 0 : null;
  return value;
}

export function compareGameValues(a: SortValue, b: SortValue, sort: GameSort): number {
  // Missing values stay last in both directions. Equal values keep import order.
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  const delta = typeof a === "number" && typeof b === "number"
    ? a - b : collator.compare(String(a), String(b));
  return sort.direction === "desc" ? -delta : delta;
}
