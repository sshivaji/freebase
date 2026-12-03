import type { NativeGame } from "./bulk-index";

interface Column {
  values: string[];
  codes: number[];
  postings?: number[][];
}
export interface Catalog {
  columns: Record<string, Column>;
  offsets: number[];
  lengths: number[];
  plies: number[];
  hashes: string[];
  annotated: number[];
}

const indexedFields = new Set([
  "White",
  "Black",
  "Event",
  "ECO",
  "Result",
  "Date",
  "Site", "Round", "Annotator", "Source", "WhiteElo", "BlackElo",
]);

export function catalog(games: NativeGame[]): Catalog {
  const columns: Record<string, Column> = {};
  const dictionaries: Record<string, Map<string, number>> = {};
  for (const g of games)
    for (const key of Object.keys(g.headers))
      if (!columns[key]) {
        columns[key] = {
          values: [""],
          codes: Array(games.length).fill(0),
          ...(indexedFields.has(key) ? { postings: [[]] } : {}),
        };
        dictionaries[key] = new Map([["", 0]]);
      }
  games.forEach((g, i) => {
    for (const key of Object.keys(columns)) {
      const value = g.headers[key] || "",
        column = columns[key],
        dictionary = dictionaries[key];
      let code = dictionary.get(value);
      if (code === undefined) {
        code = column.values.length;
        dictionary.set(value, code);
        column.values.push(value);
        column.postings?.push([]);
      }
      column.codes[i] = code;
      column.postings?.[code].push(i);
    }
  });
  return {
    columns,
    offsets: games.map((g) => g.offset),
    lengths: games.map((g) => g.length),
    plies: games.map((g) => g.plies),
    hashes: games.map((g) => g.fingerprint),
    annotated: games.map((g) => Number(g.annotated)),
  };
}
export const packed = async (c: Catalog) =>
  new Response(
    new Blob([JSON.stringify(c)])
      .stream()
      .pipeThrough(new CompressionStream("gzip")),
  ).blob();
