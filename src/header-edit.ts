import { parseGame, serializeGame, type GameTree } from "./model";

export const editableHeaders = ["White", "Black", "WhiteElo", "BlackElo", "Event", "Site", "Date", "Round", "ECO", "Opening", "Annotator", "Source"] as const;
export interface HeaderChange { field: string; value: string }
export interface HeaderEditRequest { db: string; ids?: string[]; search?: import("./model").Search; change: HeaderChange }
export interface HeaderEditResult { updated: number; matched: number; cancelled: boolean }

export function validateHeaderChange(change: HeaderChange): HeaderChange {
  if (!change || !editableHeaders.includes(change.field as typeof editableHeaders[number])) throw new Error("Choose a supported game-information field");
  if (typeof change.value !== "string" || change.value.length > 1024 || /[\r\n\0]/.test(change.value)) throw new Error("Use a single-line value of at most 1,024 characters");
  const value = change.value.trim();
  if (value && /Elo$/.test(change.field) && (!/^\d+$/.test(value) || Number(value) > 10000)) throw new Error("Rating must be a whole number from 0 to 10,000");
  if (value && change.field === "ECO" && !/^[A-E][0-9]{2}$/i.test(value)) throw new Error("ECO must be a code such as B12");
  if (value && change.field === "Date" && !/^(?:\d{4}|\?{4})[.-](?:0\d|1[0-2]|\?{2})[.-](?:[0-2]\d|3[01]|\?{2})$/.test(value)) throw new Error("Date must use YYYY.MM.DD; use ?? for unknown month/day");
  return { field: change.field, value: change.field === "Date" ? value.replaceAll("-", ".") : change.field === "ECO" ? value.toUpperCase() : value };
}

function apply(headers: Record<string, string>, change: HeaderChange) {
  if (change.value) headers[change.field] = change.value;
  else if (["White", "Black", "Event", "Site", "Round"].includes(change.field)) headers[change.field] = "?";
  else if (change.field === "Date") headers.Date = "????.??.??";
  else delete headers[change.field];
}

/** Edit only the tag section. No move replay in a native database's common path.
 * Unusual pre-header comments fall back to the same legal parser as the editor. */
export function changePgnHeader(pgn: string, change: HeaderChange): string {
  const headers: Record<string, string> = {};
  let cursor = 0;
  while (cursor < pgn.length) {
    while (/\s|\uFEFF/.test(pgn[cursor] || "") && cursor < pgn.length) cursor++;
    if (pgn[cursor] !== "[") break;
    let end = cursor + 1, quoted = false, escaped = false, closingQuote = false;
    for (; end < pgn.length; end++) {
      const char = pgn[end];
      if (char === "]" && (!quoted || closingQuote)) break;
      if (!/\s/.test(char)) closingQuote = char === '"' && !escaped;
      if (char === '"' && !escaped) quoted = !quoted;
      escaped = char === "\\" && !escaped;
    }
    const raw = pgn.slice(cursor + 1, end).match(/^\s*(\w+)\s+"([\s\S]*)"\s*$/);
    if (!raw || end >= pgn.length) throw new Error("Invalid saved PGN header");
    headers[raw[1]] = raw[2].replace(/\\(["\\])/g, "$1");
    cursor = end + 1;
  }
  // Non-standard leading prose/escape lines may precede further tags. The
  // canonical parser keeps their actual chess comments and avoids duplicate tags.
  const body = pgn.slice(cursor);
  if ((body.startsWith("{") || body.startsWith(";") || body.startsWith("%")) && /\[\w+\s+"/.test(body)) {
    const tree: GameTree = parseGame(pgn), before = tree.headers[change.field];
    apply(tree.headers, change);
    return before === tree.headers[change.field] ? pgn : serializeGame(tree);
  }
  const before = headers[change.field];
  apply(headers, change);
  if (before === headers[change.field]) return pgn;
  const escape = (value: string) => value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
  return Object.entries(headers).map(([name, value]) => `[${name} "${escape(value)}"]`).join("\n") + "\n\n" + body;
}
