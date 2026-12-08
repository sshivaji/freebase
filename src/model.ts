import { Chess, DEFAULT_POSITION } from "chess.js";
import { reportHeaderMatches, type ReportSearch } from "./report-filters";

export const START = DEFAULT_POSITION;
export interface MoveNode {
  id: number;
  parent: number | null;
  children: number[];
  fen: string;
  san: string;
  uci: string;
  comment: string;
  before: string;
  nags: number[];
}
export interface GameTree {
  headers: Record<string, string>;
  nodes: MoveNode[];
}
export interface Library {
  id: string;
  name: string;
  created: number;
  count: number;
  nextOrder?: number;
  readOnly?: boolean;
  study?: boolean;
  referencePack?: { id: string; complete: boolean };
  lumbras?: { year: number; sha256?: string; published?: string };
  twic?: { issue: number; sha256: string; published: string; complete: boolean; rejected: number };
}
export interface GameRecord {
  id: string;
  db: string;
  pgn: string;
  headers: Record<string, string>;
  revision: number;
  white: string;
  black: string;
  event: string;
  date: string;
  eco: string;
  result: string;
  whiteElo: number;
  blackElo: number;
  plies: number;
  positions: string[];
  fingerprint: string;
  order: number;
  nameGrams: string[];
  positionChunk?: string;
  legacyPositions?: string[];
}
export interface Search extends ReportSearch {
  /** Validated Scoutfish JSON; main-line position patterns and sequences. */
  scout?: string;
  /** Indexed substring search across either player and the event. */
  headerText?: string;
  text?: string;
  white?: string;
  black?: string;
  ignoreColors?: boolean;
  exactPlayers?: boolean;
  event?: string;
  site?: string;
  round?: string;
  annotator?: string;
  source?: string;
  whiteMin?: number;
  whiteMax?: number;
  blackMin?: number;
  blackMax?: number;
  minMoves?: number;
  maxMoves?: number;
  eventExact?: boolean;
  result?: string;
  eco?: string;
  from?: string;
  to?: string;
  rating?: number;
  position?: string;
  material?: string;
  pawns?: string;
  annotated?: boolean;
}
export function hasSearchFilters(search: Search): boolean {
  return Object.entries(search).some(([key, value]) => Boolean(value) ||
    (["whiteMin", "whiteMax", "blackMin", "blackMax", "minMoves", "maxMoves"].includes(key) && typeof value === "number" && Number.isFinite(value)));
}
const nagSymbols: Record<string, number> = {
  "!": 1,
  "?": 2,
  "!!": 3,
  "??": 4,
  "!?": 5,
  "?!": 6,
};
export const glyph = (n: number) =>
  ({
    1: "!",
    2: "?",
    3: "!!",
    4: "??",
    5: "!?",
    6: "?!",
    10: "=",
    13: "∞",
    14: "⩲",
    15: "⩱",
    16: "±",
    17: "∓",
    18: "+-",
    19: "-+",
  })[n] || `$${n}`;
export function blankGame(fen = START): GameTree {
  const c = new Chess(fen);
  return {
    headers: {
      Event: "Casual game",
      Site: "?",
      Date: new Date().toISOString().slice(0, 10).replaceAll("-", "."),
      Round: "?",
      White: "?",
      Black: "?",
      Result: "*",
      ...(fen !== START ? { SetUp: "1", FEN: c.fen({ forceEnpassantSquare: true }) } : {}),
    },
    nodes: [
      {
        id: 0,
        parent: null,
        children: [],
        // Polyglot includes a pseudo-legal en-passant target even if the pawn
        // is pinned. Search identity still normalizes it in positionKey().
        fen: c.fen({ forceEnpassantSquare: true }),
        san: "",
        uci: "",
        comment: "",
        before: "",
        nags: [],
      },
    ],
  };
}

/** Ignore clocks but retain turn, castling and legal en-passant rights. */
export function positionKey(fen: string): string {
  return new Chess(fen).fen().split(" ").slice(0, 4).join(" ");
}
export function materialKey(fen: string): string {
  const pieces = fen.split(" ")[0].replace(/[1-8/]/g, "");
  return [..."KQRBNPkqrbnp"]
    .map((p) => p + [...pieces].filter((v) => v === p).length)
    .join("");
}
export function pawnKey(fen: string): string {
  const c = new Chess(fen);
  return c
    .board()
    .flat()
    .filter((p) => p?.type === "p")
    .map((p) => `${p!.color}${p!.square}`)
    .sort()
    .join(",");
}

type Token = {
  type: "word" | "comment" | "tag" | "open" | "close";
  value: string;
};
function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s|\uFEFF/.test(c)) {
      i++;
      continue;
    }
    if (c === "%" && (i === 0 || text[i - 1] === "\n")) {
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }
    if (c === "{" || c === ";") {
      let value = "";
      i++;
      if (c === "{") {
        let depth = 1;
        while (i < text.length && depth) {
          const v = text[i++];
          if (v === "{") {
            depth++;
            value += "[";
          } else if (v === "}") {
            if (--depth) value += "]";
          } else value += v;
        }
        if (depth) throw new Error("Unclosed PGN comment");
      } else {
        while (i < text.length && text[i] !== "\n") value += text[i++];
        i++;
      }
      out.push({ type: "comment", value: value.trim() });
      continue;
    }
    if (c === "[") {
      let value = "",
        quoted = false,
        escaped = false,
        closingQuote = false;
      i++;
      while (i < text.length) {
        const v = text[i++];
        // Some reference exports contain unescaped quotes in tag values.
        // The final quote + bracket still closes that tag; do not swallow the
        // following games while waiting for a balanced quote count.
        if (v === "]" && (!quoted || closingQuote)) break;
        value += v;
        if (!/\s/.test(v)) closingQuote = v === '"' && !escaped;
        if (v === '"' && !escaped) quoted = !quoted;
        escaped = v === "\\" && !escaped;
      }
      out.push({ type: "tag", value });
      continue;
    }
    if (c === "(" || c === ")") {
      out.push({ type: c === "(" ? "open" : "close", value: c });
      i++;
      continue;
    }
    let value = "";
    while (i < text.length && !/[\s{};()[\]]/.test(text[i])) value += text[i++];
    if (!value) throw new Error(`Unexpected PGN character: ${text[i]}`);
    // Separate glued move numbers and annotation codes, e.g. 1.e4$1.
    value = value.replace(/^\d+\.(?:\.{2})?/, "");
    for (const part of value.split(/(\$\d+)/).filter(Boolean))
      out.push({ type: "word", value: part });
  }
  return out;
}
/** Strict legal replay, preserving variations, all NAGs and raw comment directives. */
export function parseGame(pgn: string): GameTree {
  const tokens = tokenize(pgn);
  const headers: Record<string, string> = {};
  for (const t of tokens.filter((t) => t.type === "tag")) {
    const m = t.value.match(/^\s*(\w+)\s+"([\s\S]*)"\s*$/);
    if (!m) throw new Error(`Invalid PGN header: ${t.value.slice(0, 60)}`);
    headers[m[1]] = m[2].replace(/\\(["\\])/g, "$1");
  }
  if (
    headers.Variant &&
    !["standard", "chess", "normal"].includes(headers.Variant.toLowerCase()) &&
    !(headers.Variant.toLowerCase() === "from position" && headers.FEN)
  )
    throw new Error(`Unsupported variant: ${headers.Variant}`);
  const tree = blankGame(headers.FEN || START);
  tree.headers = {
    ...tree.headers,
    Event: "?",
    Date: "????.??.??",
    ...headers,
  };
  let current = 0;
  const board = new Chess(tree.nodes[0].fen);
  let variationStart = false,
    beforeComment = "";
  const stack: number[] = [];
  for (const t of tokens) {
    if (t.type === "tag") continue;
    if (t.type === "open") {
      if (tree.nodes[current].parent === null)
        throw new Error("Variation has no preceding move");
      stack.push(current);
      current = tree.nodes[current].parent!;
      board.load(tree.nodes[current].fen);
      variationStart = true;
      beforeComment = "";
      continue;
    }
    if (t.type === "close") {
      if (!stack.length) throw new Error("Unmatched variation closing bracket");
      current = stack.pop()!;
      board.load(tree.nodes[current].fen);
      variationStart = false;
      beforeComment = "";
      continue;
    }
    if (t.type === "comment") {
      if (variationStart) {
        beforeComment = [beforeComment, t.value].filter(Boolean).join(" ");
        continue;
      }
      const n = tree.nodes[current];
      n.comment = [n.comment, t.value].filter(Boolean).join(" ");
      continue;
    }
    let san = t.value;
    if (/^\d+\.*$|^\.+$/.test(san)) continue;
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(san)) {
      if (!stack.length) tree.headers.Result = san;
      continue;
    }
    if (/^\$\d+$/.test(san)) {
      tree.nodes[current].nags.push(Number(san.slice(1)));
      continue;
    }
    if (nagSymbols[san]) {
      tree.nodes[current].nags.push(nagSymbols[san]);
      continue;
    }
    const suffix = san.match(/(!!|\?\?|!\?|\?!|!|\?)$/)?.[0];
    if (suffix) san = san.slice(0, -suffix.length);
    try {
      const normalized = san.replace(/^0-0-0/, "O-O-O").replace(/^0-0/, "O-O");
      let move;
      try {
        move = board.move(normalized, { strict: true });
      } catch (error) {
        // Historical PGN exporters sometimes abbreviate en passant as only
        // "b6". Resolve that notation only if exactly one legal EP capture fits.
        const target = normalized.replace(/[+#]$/, "");
        let candidates =
          /^[a-h][36]$/.test(target) && board.fen().split(" ")[3] === target
            ? board
                .moves({ verbose: true })
                .filter((m) => m.flags.includes("e") && m.to === target)
            : [];
        // Some older exporters put an x in origin-qualified notation even
        // for a quiet move (e.g. bxb5 for a pawn on b6). Match the supplied
        // piece/origin/destination against legal moves, just as the C++ importer
        // does; never guess if more than one legal move matches.
        const long = normalized.match(
          /^([KQRBN]?)([a-h][1-8]|[a-h]|[1-8])[-x]?([a-h][1-8])(?:=?([QRBN]))?[+#]*$/,
        );
        if (!candidates.length && long) {
          const [, piece, origin, target, promotion] = long;
          candidates = board
            .moves({ verbose: true })
            .filter(
              (m) =>
                m.to === target &&
                (origin.length === 2
                  ? m.from === origin
                  : m.from.includes(origin)) &&
                (piece
                  ? m.piece === piece.toLowerCase()
                  : origin.length === 2 || m.piece === "p") &&
                (m.promotion || "") === (promotion?.toLowerCase() || ""),
            );
        }
        if (candidates.length !== 1) throw error;
        move = board.move({
          from: candidates[0].from,
          to: candidates[0].to,
          promotion: candidates[0].promotion,
        });
      }
      const id = tree.nodes.length;
      tree.nodes.push({
        id,
        parent: current,
        children: [],
        fen: move.after,
        san: move.san,
        uci: move.from + move.to + (move.promotion || ""),
        comment: "",
        before: beforeComment,
        nags: suffix ? [nagSymbols[suffix]] : [],
      });
      tree.nodes[current].children.push(id);
      current = id;
      variationStart = false;
      beforeComment = "";
    } catch {
      throw new Error(
        `Cannot replay “${san}” after ${moveLabel(tree, current) || "the starting position"}. The game was not silently truncated.`,
      );
    }
  }
  if (stack.length) throw new Error("Unclosed PGN variation");
  return tree;
}
export function moveLabel(tree: GameTree, id: number): string {
  const n = tree.nodes[id];
  if (n.parent === null) return "";
  const f = tree.nodes[n.parent].fen.split(" ");
  return `${f[5]}${f[1] === "w" ? "." : "…"} ${n.san}`;
}
export function pathTo(tree: GameTree, id: number): MoveNode[] {
  const path: MoveNode[] = [];
  while (id !== 0) {
    const n = tree.nodes[id];
    path.unshift(n);
    id = n.parent!;
  }
  return path;
}
/** FEN alone loses repetition history. Null moves deliberately start a new
 * hypothetical history, matching the engine's UCI-position construction. */
export function chessAt(tree: GameTree, id: number): Chess {
  const board = new Chess(tree.nodes[0].fen);
  for (const node of pathTo(tree, id)) {
    if (node.san === "--") board.load(node.fen);
    else board.move(node.san);
  }
  return board;
}
export function positionStatus(board: Chess): string {
  if (board.isCheckmate()) return `Checkmate · ${board.turn() === "w" ? "Black" : "White"} wins`;
  if (board.isStalemate()) return "Draw · stalemate";
  if (board.isInsufficientMaterial()) return "Draw · insufficient material";
  if (board.isThreefoldRepetition()) return "Draw available · threefold repetition";
  if (board.isDrawByFiftyMoves()) return "Draw available · fifty-move rule";
  return `${board.turn() === "w" ? "White" : "Black"} to move${board.isCheck() ? " · check" : ""}`;
}
export function mainline(tree: GameTree): MoveNode[] {
  const path: MoveNode[] = [];
  let id = 0;
  while (tree.nodes[id].children.length) {
    id = tree.nodes[id].children[0];
    path.push(tree.nodes[id]);
  }
  return path;
}
export function playMove(
  tree: GameTree,
  parent: number,
  uciOrSan: string,
): number {
  const c = new Chess(tree.nodes[parent].fen);
  const m = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uciOrSan)
    ? c.move({
        from: uciOrSan.slice(0, 2),
        to: uciOrSan.slice(2, 4),
        promotion: uciOrSan[4],
      })
    : c.move(uciOrSan);
  const uci = m.from + m.to + (m.promotion || "");
  const existing = tree.nodes[parent].children.find(
    (id) => tree.nodes[id].uci === uci,
  );
  if (existing !== undefined) return existing;
  const id = tree.nodes.length;
  tree.nodes.push({
    id,
    parent,
    children: [],
    fen: c.fen({ forceEnpassantSquare: true }),
    san: m.san,
    uci,
    comment: "",
    before: "",
    nags: [],
  });
  tree.nodes[parent].children.push(id);
  return id;
}
export function serializeGame(tree: GameTree): string {
  const escape = (s: string) =>
    s.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
  const headers = { ...tree.headers };
  if (tree.nodes[0].fen !== START) {
    headers.SetUp = "1";
    headers.FEN = tree.nodes[0].fen;
  } else {
    delete headers.SetUp;
    delete headers.FEN;
  }
  const comment = (s: string) => (s ? ` {${s.replace(/[{}]/g, "")}}` : "");
  const line = (id: number): string => {
    let s = "";
    while (true) {
      const n = tree.nodes[id];
      s += `${s ? " " : ""}${n.before ? comment(n.before).trim() + " " : ""}${moveLabel(tree, id).replace("…", "...")}${n.nags.map((n) => ` $${n}`).join("")}${comment(n.comment)}`;
      const siblings = tree.nodes[n.parent!].children;
      if (siblings[0] === id)
        for (const other of siblings.slice(1)) s += ` (${line(other)})`;
      if (!n.children.length) break;
      id = n.children[0];
    }
    return s;
  };
  return (
    Object.entries(headers)
      .map(([k, v]) => `[${k} "${escape(v)}"]`)
      .join("\n") +
    "\n\n" +
    comment(tree.nodes[0].comment).trim() +
    " " +
    (tree.nodes[0].children.length
      ? line(tree.nodes[0].children[0]) + " "
      : "") +
    (headers.Result || "*") +
    "\n"
  );
}

/** Stream-aware game boundaries: comments/variations cannot split games. */
export class PgnSplitter {
  private buffer = "";
  private scan = 0;
  private brace = 0;
  private semicolon = false;
  private tag = false;
  private quote = false;
  private escape = false;
  private closingQuote = false;
  private depth = 0;
  private moves = false;
  private token = "";
  private tokenStart = -1;
  private terminated = false;
  push(chunk: string, final = false): string[] {
    this.buffer += chunk;
    const out: string[] = [];
    let start = 0, nextScan = this.buffer.length;
    const finishToken = () => {
      if (!this.token) return;
      if (this.depth === 0) {
        const result = /^(1-0|0-1|1\/2-1\/2|\*)$/.test(this.token);
        // Repeated results, NAGs, comments and trailing RAVs remain attached to
        // the preceding record. Only actual new movetext starts a bare game.
        if (this.terminated && !result && !/^\$|^[!?]+$/.test(this.token)) {
          const game = this.buffer.slice(start, this.tokenStart).trim();
          if (game) out.push(game);
          start = this.tokenStart;
          this.terminated = false;
        }
        if (result) this.terminated = true;
      }
      this.token = "";
      this.tokenStart = -1;
    };
    for (let i = this.scan; i < this.buffer.length; i++) {
      const c = this.buffer[i];
      if (this.semicolon) {
        if (c === "\n") this.semicolon = false;
        continue;
      }
      if (this.brace) {
        if (c === "{") this.brace++;
        if (c === "}") this.brace--;
        continue;
      }
      if (this.tag) {
        if (c === "]" && (!this.quote || this.closingQuote)) {
          this.tag = false;
          this.quote = false;
        }
        if (!/\s/.test(c)) this.closingQuote = c === '"' && !this.escape;
        if (c === '"' && !this.escape) this.quote = !this.quote;
        this.escape = c === "\\" && !this.escape;
        continue;
      }
      // PgnByteStream scans raw ASCII-compatible bytes before decoding. A
      // concatenated UTF-8 BOM is whitespace, including across chunk boundaries.
      if (c === "\xef") {
        if (i + 3 > this.buffer.length && !final) { nextScan = i; break; }
        if (this.buffer.slice(i, i + 3) === "\xef\xbb\xbf") { finishToken(); i += 2; continue; }
      }
      if (/[\s\uFEFF{};()[\]]/.test(c) || (c === "%" && (i === 0 || this.buffer[i - 1] === "\n"))) finishToken();
      if (c === "{") {
        this.brace = 1;
        continue;
      }
      if (
        c === ";" ||
        (c === "%" && (i === 0 || this.buffer[i - 1] === "\n"))
      ) {
        this.semicolon = true;
        continue;
      }
      if (c === "[") {
        if (this.moves && this.depth === 0) {
          const game = this.buffer.slice(start, i).trim();
          if (game) out.push(game);
          start = i;
          this.moves = false;
          this.terminated = false;
        }
        this.tag = true;
        this.closingQuote = false;
        continue;
      }
      if (c === "(") this.depth++;
      if (c === ")") this.depth--;
      if (!/\s|\uFEFF/.test(c)) {
        this.moves = true;
        if (c !== "(" && c !== ")") {
          if (this.tokenStart < 0) this.tokenStart = i;
          // Bound token memory even for damaged unbroken records.
          if (this.token.length <= 16) this.token += c;
        }
      }
    }
    if (final) finishToken();
    this.buffer = this.buffer.slice(start);
    if (this.tokenStart >= 0) this.tokenStart -= start;
    this.scan = nextScan - start;
    if (this.buffer.length > 8 * 1024 * 1024)
      throw new Error(
        "A PGN record exceeds 8 MB. Check for an unclosed comment or header, or split the study into smaller games. Earlier imported games are saved.",
      );
    if (final) {
      if (this.buffer.trim()) out.push(this.buffer.trim());
      this.buffer = "";
      this.scan = 0;
      this.brace = this.depth = 0;
      this.semicolon = this.tag = this.quote = this.escape = this.closingQuote = this.moves = this.terminated = false;
      this.token = ""; this.tokenStart = -1;
    }
    return out;
  }
}
export function splitGames(text: string): string[] {
  return new PgnSplitter().push(text, true);
}
export function matches(g: GameRecord, q: Search): boolean {
  if (!reportHeaderMatches((name) => g.headers[name] || "", q)) return false;
  const norm = (s: string) => s.toLocaleLowerCase();
  const headerText = q.headerText?.trim().toLocaleLowerCase();
  if (headerText && ![g.white, g.black, g.event].some((v) => v.includes(headerText)))
    return false;
  if (
    q.text &&
    !norm(Object.values(g.headers).join(" ") + " " + g.pgn).includes(
      norm(q.text),
    )
  )
    return false;
  const player = (value: string, query?: string) => !query?.trim() || (q.exactPlayers ? value.trim() === norm(query.trim()) : value.includes(norm(query.trim())));
  if (!(player(g.white, q.white) && player(g.black, q.black)) &&
      !(q.ignoreColors && player(g.black, q.white) && player(g.white, q.black))) return false;
  if (q.event && !g.event.includes(norm(q.event))) return false;
  for (const [field, header] of [["site", "Site"], ["round", "Round"], ["annotator", "Annotator"], ["source", "Source"]] as const)
    if (q[field] && !norm(g.headers[header] || "").includes(norm(q[field]!.trim()))) return false;
  if (!ratingInRange(g.whiteElo, q.whiteMin, q.whiteMax) || !ratingInRange(g.blackElo, q.blackMin, q.blackMax)) return false;
  if ((q.minMoves !== undefined && Math.ceil(g.plies / 2) < q.minMoves) || (q.maxMoves !== undefined && Math.ceil(g.plies / 2) > q.maxMoves)) return false;
  if (q.eventExact && q.event && g.event !== norm(q.event)) return false;
  if (
    (q.result && g.result !== q.result) ||
    (q.eco && !g.eco.startsWith(q.eco.toUpperCase()))
  )
    return false;
  if (
    (q.from && g.date < q.from.replaceAll("-", ".")) ||
    (q.to && g.date > q.to.replaceAll("-", "."))
  )
    return false;
  if (q.rating && (g.whiteElo + g.blackElo) / 2 < q.rating) return false;
  if (q.annotated && !/[{$(]/.test(g.pgn.replace(/^\[.*$/gm, ""))) return false;
  if (q.material || q.pawns) {
    const tree = parseGame(g.pgn);
    if (
      !tree.nodes.some(
        (n) =>
          (!q.material || materialKey(n.fen) === q.material) &&
          (!q.pawns || pawnKey(n.fen) === q.pawns),
      )
    )
      return false;
  }
  return true;
}

export function ratingInRange(value: number, min?: number, max?: number): boolean {
  if (min === undefined && max === undefined) return true;
  return value > 0 && Number.isFinite(value) && (min === undefined || value >= min) && (max === undefined || value <= max);
}

export function nameGrams(
  db: string,
  headers: Record<string, string>,
): string[] {
  const grams = new Set<string>();
  for (const field of ["White", "Black", "Event"]) {
    const text = (headers[field] || "").toLocaleLowerCase();
    for (let i = 0; i < text.length - 2; i++)
      grams.add(`${db}|${field.toLowerCase()}|${text.slice(i, i + 3)}`);
  }
  return [...grams];
}

export const DEMO_PGN = `[Event "Freebase · annotated example"]
[Site "Local example"]
[Date "2026.01.01"]
[Round "1"]
[White "Example, White"]
[Black "Example, Black"]
[Result "*"]
[ECO "C84"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 {The bishop puts pressure on the knight that defends e5.} (3. Bc4 Nf6 4. d3) 3... a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 *

[Event "Freebase · transposition A"]
[White "Example, White"]
[Black "Example, Black"]
[Result "*"]
1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. Nf3 O-O *

[Event "Freebase · transposition B"]
[White "Example, Black"]
[Black "Example, White"]
[Result "*"]
1. d4 g6 2. c4 Bg7 3. Nc3 d6 4. Nf3 Nf6 5. e4 O-O *
`;
