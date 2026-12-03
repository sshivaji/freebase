import { Chess } from "chess.js";

export type ScoutCondition = Record<string, string | string[] | string[][]>;
export type ScoutQuery = ScoutCondition | { sequence: (ScoutCondition | { streak: ScoutCondition[] })[] } | { streak: ScoutCondition[] };
const keys = new Set(["pattern", "empty", "attack", "material", "imbalance", "sub-fen", "white-move", "black-move", "moved", "captured", "stm", "result", "result-type", "pass"]);
function require(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message); }
function squareMask(mask: string) {
  if (/^[a-h?][1-8?]$/.test(mask)) return true;
  if (!/^\[[^\[\]]+\]$/.test(mask)) return false;
  return mask.slice(1, -1).split(",").every((s) => {
    const m = s.match(/^([a-h?])(?:-([a-h]))?([1-8?])?(?:-([1-8]))?$/);
    return m && (!m[2] || (m[1] !== "?" && m[1] <= m[2])) && (!m[4] || (m[3] && m[3] !== "?" && m[3] <= m[4]));
  });
}
export function isDesignator(s: string) { return /^[KQRBNPAkqrbnpa]/.test(s) && squareMask(s.slice(1)); }
function strings(v: unknown): string[] {
  const values = typeof v === "string" ? [v] : v;
  require(Array.isArray(values) && values.length > 0 && values.length <= 32 && values.every((s) => typeof s === "string" && s.length <= 256), "Use text or a list of up to 32 text values.");
  return values;
}
/** Strictly reject typos: upstream Scout otherwise silently ignores unknown rules. */
export function parseScoutQuery(text: string): ScoutQuery {
  require(text.length <= 16000, "Pattern query is too long (maximum 16,000 characters).");
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error("The advanced query must be valid JSON."); }
  let count = 0;
  function check(value: unknown, container = "", depth = 0) {
    require(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length, "Enter at least one pattern rule.");
    const q = value as Record<string, unknown>;
    require(depth <= 2, "A sequence may contain conditions or streaks.");
    for (const [key, v] of Object.entries(q)) {
      if (key === "sequence" || key === "streak") {
        require(Object.keys(q).length === 1 && (depth === 0 || (container === "sequence" && key === "streak")), "Sequence/streak must stand alone; nested sequences are not supported.");
        require(Array.isArray(v) && v.length > 0 && v.length <= 32, "Use 1–32 sequence steps.");
        for (const step of v) check(step, key, depth + 1);
        return;
      }
      require(keys.has(key), `Unknown Scoutfish rule: ${key}.`);
      if (key === "attack") {
        require(Array.isArray(v) && v.length > 0 && v.length <= 16 && v.every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every((s) => typeof s === "string" && isDesignator(s))), "Attack uses pairs, e.g. [[\"Nd5\", \"pf6\"]].");
      } else if (key === "stm") require(v === "white" || v === "black", "Side to move must be white or black.");
      else if (key === "result-type") require(v === "mate" || v === "stalemate", "Result type must be mate or stalemate.");
      else if (key === "pass") require(v === "", "pass must be an empty string.");
      else if (key === "moved" || key === "captured") require(typeof v === "string" && /^[PNBRQK]*$/.test(v) && (key === "captured" || v.length), "Use uppercase piece types: PNBRQK.");
      else for (const s of strings(v)) {
        if (key === "pattern") require(isDesignator(s), `Invalid piece pattern “${s}”. Try Nd5, pf6 or N[c-e4-6].`);
        else if (key === "empty") require(squareMask(s), `Invalid empty-square pattern “${s}”.`);
        else if (key === "material") require(/^K[QRBNP]*K[QRBNP]*$/.test(s) && s.split("K").slice(1).every((side) => side.length <= 15), "Material lists White then Black, each starting with K (up to 16 pieces per side): e.g. KRPKR.");
        else if (key === "imbalance") require(/^[QRBNP]*v[QRBNP]*$/.test(s) && s.split("v").every((side) => side.length <= 15), "Imbalance uses White v Black, up to 15 pieces per side: e.g. PPvN.");
        else if (key.endsWith("-move")) require(/^(O-O(-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h][1-8](=[QRBN])?|[a-h]x[a-h][1-8](=[QRBN])?)[+#]?$/.test(s), `Invalid SAN move “${s}”. Try Nxd5, O-O or e8=Q.`);
        else if (key === "result") require(["1-0", "0-1", "1/2-1/2", "*"].includes(s), "Use a chess result: 1-0, 0-1, 1/2-1/2 or *.");
        else if (key === "sub-fen") {
          const ranks = s.split(" ")[0].split("/");
          require(ranks.length === 8 && ranks.every((r) => /^[PNBRQKpnbrqk1-8]+$/.test(r) && [...r].reduce((sum, c) => sum + (/\d/.test(c) ? Number(c) : 1), 0) === 8), "Sub-FEN needs eight complete ranks; empty squares act as wildcards.");
          require(["K", "k"].every((p) => [...ranks.join("")].filter((c) => c === p).length <= 1) && [..."PNBRQpnbrq"].every((p) => [...ranks.join("")].filter((c) => c === p).length <= 15), "Sub-FEN has too many pieces of one type.");
        }
      }
    }
    require(++count <= 64, "Use at most 64 conditions.");
  }
  check(parsed);
  return parsed as ScoutQuery;
}
export function boardPatterns(fen: string, pawnsOnly = false) {
  return new Chess(fen).board().flat().flatMap((p) => p && (!pawnsOnly || p.type === "p") ? [(p.color === "w" ? p.type.toUpperCase() : p.type) + p.square] : []);
}
export function boardMaterial(fen: string) {
  const board = new Chess(fen).board().flat();
  return ["w", "b"].map((color) => [..."kqrbnp"].map((type) => type.toUpperCase().repeat(board.filter((p) => p?.color === color && p.type === type).length)).join("")).join("");
}
export const scoutPresets = [
  { name: "White knight on d5", query: { pattern: ["Nd5"] } },
  { name: "Bishop pair against knights, no pawns", query: { material: ["KBBKNN", "KNNKBB"] } },
  { name: "White O-O, then Black O-O-O", query: { sequence: [{ "white-move": "O-O" }, { "black-move": "O-O-O" }] } },
  { name: "Kingside pawn advance", query: { sequence: [{ pattern: ["Pf4", "Pg3"] }, { pattern: ["Pf5", "Pg4"] }] } },
  { name: "Knight attacks a queen", query: { attack: [["N??", "q??"]] } },
  { name: "Rook ending, extra white pawn", query: { material: "KRPKR" } },
  { name: "White queen promotion", query: { "white-move": ["a8=Q", "b8=Q", "c8=Q", "d8=Q", "e8=Q", "f8=Q", "g8=Q", "h8=Q"] } },
] satisfies { name: string; query: ScoutQuery }[];
