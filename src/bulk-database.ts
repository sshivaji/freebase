import { storeBinary, readBinary, storageError } from "./storage-binary";
import { checkDatabaseWrite } from "./database-policy";
import { maintenanceConflict, type MaintenanceChange } from "./maintenance";
import { ScoutIndex } from "./scout-index";
import { parseScoutQuery } from "./scout-query";
import { importFailure } from "./import-error";
import { addReferenceDetails, emptyReferenceDetails, type ReferenceDetails } from "./reference-details";
import { changePgnHeader, validateHeaderChange, type HeaderEditRequest, type HeaderEditResult } from "./header-edit";
import { Statistics } from "./statistics";
import { PlayerLookup } from "./player-lookup";
import { classifiedCode, classifyPositionIndex, needsOpening, openingKeys, type OpeningKeys } from "./opening-classifier";
import { loadOpenings, type Opening } from "./openings";
import { Preparation, type PreparationRequest } from "./preparation";
import { playerNameKey, yearMatches, openingGroup } from "./report-filters";
import { navigationIndex, type NavigationRequest } from "./game-navigation";
import { catalog, packed, type Catalog } from "./bulk-catalog";
import {
  importBatches,
  importWorkerCount,
  MAX_IMPORT_WORKERS,
} from "./bulk-import-pool";
import {
  BulkIndex,
  possiblyContains,
  commonTrees,
  type TreeSummary,
} from "./bulk-index";
import { indexedMove } from "./chessdb";
import {
  matches,
  ratingInRange,
  hasSearchFilters,
  parseGame,
  serializeGame,
  type GameRecord,
  type Library,
  type Search,
} from "./model";
import { mixedText } from "./pgn-stream";
import { gameColumns, gameSortValue, compareGameValues, type GameSort, type SortValue } from "./game-sort";
import { ScidReader, type ScidSource } from "./scid-reader";

export interface BulkLibrary extends Library {
  storage?: "native-v1";
  generation?: number;
}
interface Segment {
  id: string;
  db: string;
  version: number;
  start: number;
  count: number;
  active: Uint8Array;
  revisions: Uint32Array;
  orders: Float64Array;
  filter: Blob;
  legacyEncoding?: boolean;
  scid?: { source: string; first: number };
  indexReady?: boolean;
  trees?: Record<string, TreeSummary>;
}
interface Block {
  scout?: Blob;
  id: string;
  version: number;
  pgn: Blob;
  index: Blob;
  catalog: Blob;
}
type Ref = { segment: Segment; row: number };
const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(readBinary<T>(r.result));
    r.onerror = () => reject(r.error);
  });
const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error || new Error("Database transaction aborted"));
    tx.onerror = (event) => reject(storageError(tx, event));
  });
const yieldTask = () => new Promise<void>((r) => setTimeout(r, 0));
const gameId = (s: Segment, row: number) => `native:${s.db}:${s.id}:${row}`;
export function nativeLibrary(id: string) {
  return id.startsWith("native:") ? id.split(":")[1] : undefined;
}
function unpack(id: string) {
  const [, db, segment, row] = id.split(":");
  if (!db || !segment || !/^\d+$/.test(row))
    throw new Error("Invalid game reference");
  return { db, segment, row: Number(row) };
}
const value = (c: Catalog, field: string, row: number) => {
  const col = c.columns[field];
  return col ? col.values[col.codes[row]] : "";
};
function brief(
  ref: Ref,
  c: Catalog,
): Omit<GameRecord, "pgn" | "positions" | "fingerprint" | "nameGrams"> {
  const s = ref.segment,
    i = ref.row;
  const headers = Object.fromEntries(
    Object.keys(c.columns)
      .map((k) => [k, value(c, k, i)])
      .filter(([, v]) => v !== ""),
  );
  return {
    id: gameId(s, i),
    db: s.db,
    revision: s.revisions[i],
    order: s.orders[i],
    headers,
    white: (headers.White || "?").toLocaleLowerCase(),
    black: (headers.Black || "?").toLocaleLowerCase(),
    event: (headers.Event || "?").toLocaleLowerCase(),
    date: headers.Date || "????.??.??",
    eco: (headers.ECO || "").toUpperCase(),
    result: headers.Result || "*",
    whiteElo: Number(headers.WhiteElo) || 0,
    blackElo: Number(headers.BlackElo) || 0,
    plies: c.plies[i],
  };
}

/** Large reference databases use bounded native batches, byte slices, dictionary
 * header indexes and binary position indexes. Existing row-based DBs remain readable. */
export class BulkDatabase {
  private readonly scid = new ScidReader();
  private scout = new ScoutIndex(() => this.open());
  private native = new BulkIndex();
  private catalogs = new Map<string, Promise<Catalog>>();
  private directories = new Map<
    string,
    { generation: number; segments: Segment[] }
  >();
  private filters = new Map<string, Uint8Array>();
  private selections = new Map<string, number[][]>();
  private sorted = new Map<string, Uint32Array>();
  private openingKeys?: Promise<OpeningKeys>;
  private openingCache = new Map<string, (Opening | undefined)[]>();
  private referenceTrees = new Map<string, { total: number; index: string; legacy: number; moves: { uci: string; san: string; games: number; white: number; draws: number; black: number; details?: ReferenceDetails }[] }>();
  constructor(
    private open: () => Promise<IDBDatabase>,
    private stopped: (id: number) => boolean,
    private progress: (
      id: number,
      message: string,
      current?: number,
      total?: number,
    ) => void,
  ) {}
  private async read<T>(store: string, id: string): Promise<T> {
    return request(
      (await this.open()).transaction(store).objectStore(store).get(id),
    );
  }
  async library(id: string) {
    return this.read<BulkLibrary>("libraries", id);
  }
  private async segments(db: string) {
    const lib = await this.library(db);
    if (!lib) throw new Error("Database no longer exists");
    const old = this.directories.get(db);
    if (old?.generation === (lib.generation || 0)) return old.segments;
    const segments: Segment[] = await request(
      (await this.open())
        .transaction("nativeSegments")
        .objectStore("nativeSegments")
        .index("db")
        .getAll(db),
    );
    segments.sort((a, b) => a.start - b.start);
    this.directories.set(db, { generation: lib.generation || 0, segments });
    if (this.directories.size > 3)
      this.directories.delete(this.directories.keys().next().value!);
    // Results and blobs from an older revision must never mask another tab's edit.
    this.catalogs.clear();
    this.filters.clear();
    this.selections.clear();
    this.sorted.clear();
    this.referenceTrees.clear();
    this.openingCache.clear();
    return segments;
  }
  private async block(s: Segment) {
    const block = await this.read<Block>("nativeBlocks", s.id);
    if (!block || (block.version ?? 1) !== s.version)
      throw new Error("Native database snapshot changed");
    return block;
  }
  refresh(db: string) {
    this.invalidate(db);
  }
  private async headers(s: Segment, b?: Block) {
    const key = s.id + ":" + s.version;
    let promise = this.catalogs.get(key);
    if (!promise) {
      promise = (async () => {
        const block = b || (await this.block(s));
        return new Response(
          block.catalog.stream().pipeThrough(new DecompressionStream("gzip")),
        ).json() as Promise<Catalog>;
      })();
      this.catalogs.set(key, promise);
      if (this.catalogs.size > 8)
        this.catalogs.delete(this.catalogs.keys().next().value!);
    }
    return promise;
  }
  private invalidate(db: string) {
    this.directories.delete(db);
    this.catalogs.clear();
    this.filters.clear();
    this.selections.clear();
    this.sorted.clear();
    this.referenceTrees.clear();
    this.openingCache.clear();
  }
  private async openings(s: Segment, c: Catalog, rows: number[], requestId?: number) {
    if (s.scid && !s.indexReady) return [];
    const unknown = (row: number) => needsOpening((name) => value(c, name, row));
    if (!rows.some(unknown)) return [];
    const key = `${s.id}:${s.version}`;
    const cached = this.openingCache.get(key);
    if (cached) return cached;
    const check = () => { if (requestId !== undefined && this.stopped(requestId)) throw new Error("Opening classification cancelled"); };
    check();
    if (requestId !== undefined) this.progress(requestId, "Recognizing openings from game positions…");
    this.openingKeys ||= loadOpenings().then((index) => openingKeys(index, (fen) => this.native.key(fen)))
      .catch((error) => { this.openingKeys = undefined; throw error; });
    const keys = await this.openingKeys;
    check();
    const found = await classifyPositionIndex((await this.block(s)).index, keys, s.active.length, check);
    // A game starting at an arbitrary FEN is not an opening repertoire game.
    for (let i = 0; i < found.length; i++) if (!unknown(i)) found[i] = undefined;
    this.openingCache.set(key, found);
    if (this.openingCache.size > 16) this.openingCache.delete(this.openingCache.keys().next().value!);
    return found;
  }
  private async contains(s: Segment, key: string) {
    const id = s.id + ":" + s.version;
    let filter = this.filters.get(id);
    if (!filter) {
      filter = new Uint8Array(await s.filter.arrayBuffer());
      this.filters.set(id, filter);
      if (this.filters.size > 32)
        this.filters.delete(this.filters.keys().next().value!);
    }
    return possiblyContains(filter, key);
  }
  private async raw(ref: Ref, c?: Catalog, b?: Block) {
    const scid = ref.segment.scid;
    if (scid) {
      const source = await this.read<ScidSource | undefined>("nativeBlocks", scid.source);
      if (!source) throw new Error("The saved SCID files are missing for this database.");
      return this.scid.pgn(source, scid.first + ref.row);
    }
    const block = b || (await this.block(ref.segment)),
      meta = c || (await this.headers(ref.segment, block));
    return mixedText(
      new Uint8Array(
        await block.pgn
          .slice(
            meta.offsets[ref.row],
            meta.offsets[ref.row] + meta.lengths[ref.row],
          )
          .arrayBuffer(),
      ),
    );
  }
  async get(id: string): Promise<GameRecord | undefined> {
    const ref = unpack(id),
      s = await this.read<Segment>("nativeSegments", ref.segment);
    if (!s || s.db !== ref.db || !s.active[ref.row]) return undefined;
    const b = await this.block(s),
      c = await this.headers(s, b),
      r = { segment: s, row: ref.row };
    const pgn = await this.raw(r, c, b);
    if (!pgn.trim()) throw new Error("This game’s moves could not be read from the database.");
    return {
      ...brief(r, c),
      pgn,
      positions: [],
      fingerprint: c.hashes[ref.row],
      nameGrams: [],
    };
  }
  // Dictionary values are matched once; inverted postings select game ordinals.
  // Date/ECO ranges use the same index. Arbitrary movetext/material search remains a scan.
  private headerRows(s: Segment, c: Catalog, q: Search) {
    const filters: Set<number>[] = [];
    const select = (field: string, predicate: (value: string) => boolean) => {
      const col = c.columns[field], selected = new Set<number>();
      if (!col) {
        // A missing column represents an empty header in every game (notably
        // databases with no ECO tags at all).
        if (predicate("")) s.active.forEach((active, row) => { if (active) selected.add(row); });
        return selected;
      }
      const codes = new Set<number>();
      col.values.forEach((v, code) => { if (predicate(v)) codes.add(code); });
      if (col.postings) for (const code of codes) for (const row of col.postings[code]) selected.add(row);
      // Older saved catalogs have these columns without postings. Read their
      // codes as a compatibility fallback; never open PGN movetext.
      else col.codes.forEach((code, row) => { if (codes.has(code)) selected.add(row); });
      return selected;
    };
    const playerMatches = (value: string, query: string) => q.exactPlayers
      ? value.trim().toLocaleLowerCase() === query.trim().toLocaleLowerCase()
      : value.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
    if (q.playerNames?.length) {
      const names = new Set(q.playerNames.map(playerNameKey));
      const rows = new Set<number>();
      for (const field of q.playerColor === "white" ? ["White"] : q.playerColor === "black" ? ["Black"] : ["White", "Black"])
        for (const row of select(field, (v) => names.has(playerNameKey(v)))) rows.add(row);
      filters.push(rows);
    }
    if (q.yearFrom !== undefined || q.yearTo !== undefined) filters.push(select("Date", (v) => yearMatches(v, q)));
    if (q.ecoGroup) filters.push(select("ECO", (v) => openingGroup(v) === q.ecoGroup));
    if (q.ignoreColors && (q.white?.trim() || q.black?.trim())) {
      const pair = (white: string | undefined, black: string | undefined) => {
        const a = white?.trim() ? select("White", (v) => playerMatches(v, white)) : null;
        const b = black?.trim() ? select("Black", (v) => playerMatches(v, black)) : null;
        return a && b ? new Set([...a].filter((row) => b.has(row))) : a || b || new Set<number>();
      };
      filters.push(new Set([...pair(q.white, q.black), ...pair(q.black, q.white)]));
    }
    const headerText = q.headerText?.trim().toLocaleLowerCase();
    if (headerText) {
      const selected = new Set<number>();
      // Union the existing player/event postings, then intersect other filters.
      // In particular, do not open PGN blobs to find a player's name.
      for (const field of ["White", "Black", "Event"]) {
        const col = c.columns[field];
        col?.values.forEach((v, code) => {
          if (v.toLocaleLowerCase().includes(headerText))
            for (const row of col.postings![code]) selected.add(row);
        });
      }
      filters.push(selected);
    }
    for (const [field, predicate] of [
      [
        "White",
        q.white?.trim() && !q.ignoreColors
          ? (v: string) =>
              playerMatches(v, q.white!)
          : null,
      ],
      [
        "Black",
        q.black?.trim() && !q.ignoreColors
          ? (v: string) =>
              playerMatches(v, q.black!)
          : null,
      ],
      [
        "Event",
        q.event
          ? (v: string) =>
              q.eventExact ? v.toLocaleLowerCase() === q.event!.toLocaleLowerCase() : v.toLocaleLowerCase().includes(q.event!.toLocaleLowerCase())
          : null,
      ],
      ["Result", q.result ? (v: string) => v === q.result : null],
      ...([["site", "Site"], ["round", "Round"], ["annotator", "Annotator"], ["source", "Source"]] as const).map(([key, field]) =>
        [field, q[key] ? (v: string) => v.toLocaleLowerCase().includes(q[key]!.trim().toLocaleLowerCase()) : null]),
      ["WhiteElo", q.whiteMin !== undefined || q.whiteMax !== undefined ? (v: string) => ratingInRange(Number(v), q.whiteMin, q.whiteMax) : null],
      ["BlackElo", q.blackMin !== undefined || q.blackMax !== undefined ? (v: string) => ratingInRange(Number(v), q.blackMin, q.blackMax) : null],
      [
        "ECO",
        q.eco
          ? (v: string) => v.toUpperCase().startsWith(q.eco!.toUpperCase())
          : null,
      ],
      [
        "Date",
        q.from || q.to
          ? (v: string) =>
              (!q.from || v >= q.from.replaceAll("-", ".")) &&
              (!q.to || v <= q.to.replaceAll("-", "."))
          : null,
      ],
    ] as [string, ((v: string) => boolean) | null][]) {
      if (!predicate) continue;
      filters.push(select(field, predicate));
    }
    filters.sort((a, b) => a.size - b.size);
    const rows = filters.length
      ? [...filters[0]].sort((a, b) => a - b)
      : Array.from({ length: s.active.length }, (_, i) => i);
    return rows.filter(
      (i) =>
        s.active[i] &&
        filters.every((f) => f.has(i)) &&
        (!q.annotated || c.annotated[i]) &&
        (q.minMoves === undefined || Math.ceil(c.plies[i] / 2) >= q.minMoves) &&
        (q.maxMoves === undefined || Math.ceil(c.plies[i] / 2) <= q.maxMoves) &&
        (!q.rating ||
          ((Number(value(c, "WhiteElo", i)) || 0) +
            (Number(value(c, "BlackElo", i)) || 0)) /
            2 >=
            q.rating),
    );
  }
  private async selected(db: string, q: Search, segments: Segment[], requestId?: number) {
    const checkCancelled = () => {
      if (requestId !== undefined && this.stopped(requestId))
        throw new Error("Search cancelled");
    };
    checkCancelled();
    if (q.scout) parseScoutQuery(q.scout);
    const generation = this.directories.get(db)?.generation;
    const cacheKey = JSON.stringify([db, generation, q]);
    const cached = this.selections.get(cacheKey);
    if (cached) return cached;
    const lists: number[][] = [],
      key = q.position ? await this.native.key(q.position) : "";
    for (const s of segments) {
      checkCancelled();
      if (!s.count || (key && !(await this.contains(s, key)))) {
        lists.push([]);
        continue;
      }
      let rows: number[];
      const headerQuery = hasSearchFilters({ ...q, position: undefined });
      if (key && !headerQuery) {
        rows = [
          ...new Set(
            (
              await this.native.probe((await this.block(s)).index, q.position!)
            ).map((h) => h[0]),
          ),
        ]
          .filter((i) => s.active[i])
          .sort((a, b) => a - b);
      } else {
        const c = await this.headers(s);
        rows = this.headerRows(s, c, q);
        if (key && rows.length) {
          const hits = new Set(
            (
              await this.native.probe((await this.block(s)).index, q.position!)
            ).map((h) => h[0]),
          );
          rows = rows.filter((i) => hits.has(i));
        }
        if (q.openingCodes && rows.length) {
          const inferred = await this.openings(s, c, rows, requestId);
          rows = rows.filter((row) => q.openingCodes!.includes(classifiedCode((name) => value(c, name, row), inferred[row])));
        }
        if (rows.length && (q.text || q.material || q.pawns)) {
          const found = [],
            block = await this.block(s),
            bytes = new Uint8Array(await block.pgn.arrayBuffer());
          let scanned = 0;
          for (const row of rows) {
            if (scanned++ % 128 === 0) {
              await new Promise((resolve) => setTimeout(resolve, 0));
              checkCancelled();
            }
            const ref = { segment: s, row };
            const g = {
              ...brief(ref, c),
              pgn: mixedText(bytes.subarray(c.offsets[row], c.offsets[row] + c.lengths[row])),
              positions: [],
              fingerprint: "",
              nameGrams: [],
            };
            if (
              matches(g, { text: q.text, material: q.material, pawns: q.pawns })
            )
              found.push(row);
          }
          rows = found;
        }
      }
      if (q.scout && rows.length) {
        const c = await this.headers(s);
        const announce = (building: boolean) => {
          if (requestId !== undefined) this.progress(requestId,
            `${building ? "Preparing" : "Searching"} Scoutfish patterns · segment ${lists.length + 1} of ${segments.length}`,
            lists.length, segments.length);
        };
        announce(false);
        const block = await this.block(s);
        const index = block.scout || await this.scout.index(`segment:${s.id}`, db, s.version,
          async () => new Uint8Array(await block.pgn.arrayBuffer()), () => announce(true));
        await yieldTask(); checkCancelled();
        const hits = new Set((await this.scout.search(index, q.scout, rows.map((i) => c.offsets[i]))).map((h) => h.offset));
        rows = rows.filter((i) => hits.has(c.offsets[i]));
        await yieldTask(); checkCancelled();
      }
      lists.push(rows);
    }
    checkCancelled();
    this.selections.set(cacheKey, lists);
    if (this.selections.size > 5)
      this.selections.delete(this.selections.keys().next().value!);
    return lists;
  }
  private async orderedRows(db: string, segments: Segment[], q: Search, lists: number[][] | null, sort: GameSort, requestId?: number) {
      const field = gameColumns.find((c) => c.key === sort.column)?.header;
      if (!field) throw new Error("Unknown sort column");
      const checkCancelled = () => {
        if (requestId !== undefined && this.stopped(requestId)) throw new Error("Search cancelled");
      };
      const cacheKey = JSON.stringify([db, this.directories.get(db)?.generation, q, sort]);
      let sorted = this.sorted.get(cacheKey);
      if (!sorted) {
        const entries: { segment: number; row: number; order: number; value: SortValue }[] = [];
        for (let j = 0; j < segments.length; j++) {
          checkCancelled();
          const s = segments[j];
          if (!s.count || (lists && !lists[j].length)) continue;
          const c = await this.headers(s), col = c.columns[field];
          const values = col?.values.map((v) => gameSortValue(sort.column, v));
          const append = (row: number) => entries.push({
            segment: j, row, order: s.orders[row],
            value: values?.[col.codes[row]] ?? null,
          });
          if (lists) lists[j].forEach(append);
          else s.active.forEach((active, row) => { if (active) append(row); });
        }
        checkCancelled();
        entries.sort((a, b) => compareGameValues(a.value, b.value, sort) || a.order - b.order);
        // Keep only compact row references between pages, not complete game records.
        sorted = new Uint32Array(entries.length * 2);
        entries.forEach((e, i) => { sorted![2 * i] = e.segment; sorted![2 * i + 1] = e.row; });
        this.sorted.set(cacheKey, sorted);
        if (this.sorted.size > 2) this.sorted.delete(this.sorted.keys().next().value!);
      }
      return sorted;
  }
  async query(args: {
    db: string;
    search?: Search;
    offset?: number;
    limit?: number;
    sort?: GameSort;
  }, requestId?: number) {
    const segments = await this.segments(args.db),
      q = args.search || {},
      filtered = hasSearchFilters(q);
    const lists = filtered ? await this.selected(args.db, q, segments, requestId) : null;
    const count = lists
      ? lists.reduce((n, a) => n + a.length, 0)
      : segments.reduce((n, s) => n + s.count, 0);
    if (args.sort) {
      const sorted = await this.orderedRows(args.db, segments, q, lists, args.sort, requestId);
      const checkCancelled = () => {
        if (requestId !== undefined && this.stopped(requestId)) throw new Error("Search cancelled");
      };
      const rows: ReturnType<typeof brief>[] = [];
      const headers = new Map<number, Catalog>();
      const start = Math.max(0, args.offset || 0), end = Math.min(count, start + (args.limit || 50));
      for (let i = start; i < end; i++) {
        checkCancelled();
        const j = sorted[2 * i], s = segments[j];
        let c = headers.get(j);
        if (!c) { c = await this.headers(s); headers.set(j, c); }
        rows.push(brief({ segment: s, row: sorted[2 * i + 1] }, c));
      }
      return { count, rows };
    }
    let skip = Math.max(0, args.offset || 0),
      left = args.limit || 50;
    const rows: ReturnType<typeof brief>[] = [];
    for (let j = 0; j < segments.length && left > 0; j++) {
      const s = segments[j],
        n = lists ? lists[j].length : s.count;
      if (skip >= n) {
        skip -= n;
        continue;
      }
      const ids = lists
        ? lists[j]
        : Array.from({ length: s.active.length }, (_, i) => i).filter(
            (i) => s.active[i],
          );
      const c = await this.headers(s),
        selected = ids.slice(skip, skip + left);
      rows.push(...selected.map((row) => brief({ segment: s, row }, c)));
      left -= selected.length;
      skip = 0;
    }
    return { count, rows };
  }
  async navigate(args: { db: string; search?: Search; sort?: GameSort } & NavigationRequest) {
    const segments = await this.segments(args.db), q = args.search || {};
    const lists = await this.selected(args.db, q, segments);
    const count = lists.reduce((n, rows) => n + rows.length, 0);
    const sorted = args.sort ? await this.orderedRows(args.db, segments, q, lists, args.sort) : null;
    const ref = args.current?.startsWith("native:") ? unpack(args.current) : null;
    let found = -1;
    if (ref?.db === args.db) {
      if (sorted) {
        const j = segments.findIndex((s) => s.id === ref.segment);
        for (let i = 0; i < sorted.length; i += 2)
          if (sorted[i] === j && sorted[i + 1] === ref.row) { found = i / 2; break; }
      } else {
        let offset = 0;
        for (let j = 0; j < segments.length; j++) {
          const at = segments[j].id === ref.segment ? lists[j].indexOf(ref.row) : -1;
          if (at >= 0) { found = offset + at; break; }
          offset += lists[j].length;
        }
      }
    }
    const index = navigationIndex(count, found, args.direction, args.index);
    if (index < 0) return { id: null, index, count };
    if (sorted) return { id: gameId(segments[sorted[index * 2]], sorted[index * 2 + 1]), index, count };
    let remaining = index;
    for (let j = 0; j < segments.length; j++) {
      if (remaining < lists[j].length) return { id: gameId(segments[j], lists[j][remaining]), index, count };
      remaining -= lists[j].length;
    }
    return { id: null, index: -1, count };
  }
  async ids(args: { db: string; search?: Search }) {
    const segments = await this.segments(args.db),
      lists = await this.selected(args.db, args.search || {}, segments);
    return lists.flatMap((rows, j) => rows.map((i) => gameId(segments[j], i)));
  }
  async tree(args: { db: string; fen: string; search?: Search; details?: boolean }, requestId: number) {
    const segments = await this.segments(args.db),
      key = await this.native.key(args.fen);
    const q = { ...args.search };
    delete q.position;
    const cacheKey = JSON.stringify([args.db, segments.map((s) => [s.id, s.version]), key, Object.entries(q).sort(([a], [b]) => a.localeCompare(b)), !!args.details]);
    if (this.stopped(requestId)) throw new Error("Search cancelled");
    const saved = this.referenceTrees.get(cacheKey);
    if (saved) return saved;
    const filtered = hasSearchFilters(q),
      lists = filtered ? await this.selected(args.db, q, segments, requestId) : null;
    const counts = new Map<
      number,
      { games: number; white: number; draws: number; black: number; details?: ReferenceDetails }
    >();
    let total = 0;
    for (const [j, s] of segments.entries()) {
      if (this.stopped(requestId)) throw new Error("Search cancelled");
      if (!s.count) continue;
      const cached = !filtered && !args.details && s.trees?.[key];
      if (cached) {
        total += cached.total;
        for (const [move, games, white, draws, black] of cached.moves) {
          const c = counts.get(move) || {
            games: 0,
            white: 0,
            draws: 0,
            black: 0,
          };
          c.games += games;
          c.white += white;
          c.draws += draws;
          c.black += black;
          counts.set(move, c);
        }
        continue;
      }
      if (!(await this.contains(s, key))) continue;
      const headers = args.details ? await this.headers(s) : undefined;
      const allowed = lists ? new Set(lists[j]) : null,
        seenGames = new Set<number>(),
        seenMoves = new Set<number>();
      for (const [row, move, flags] of await this.native.probe(
        (await this.block(s)).index,
        args.fen,
      )) {
        if (!s.active[row] || (allowed && !allowed.has(row))) continue;
        seenGames.add(row);
        const pair = row * 65536 + move;
        if (!(flags & 4) || !move || seenMoves.has(pair)) continue;
        seenMoves.add(pair);
        const c = counts.get(move) || {
          games: 0,
          white: 0,
          draws: 0,
          black: 0,
        };
        c.games++;
        if (headers) addReferenceDetails(c.details ||= emptyReferenceDetails(), value(headers, args.fen.split(" ")[1] === "w" ? "WhiteElo" : "BlackElo", row), value(headers, "Date", row));
        if ((flags & 3) === 0) c.white++;
        if ((flags & 3) === 1) c.black++;
        if ((flags & 3) === 2) c.draws++;
        counts.set(move, c);
      }
      total += seenGames.size;
    }
    if (this.stopped(requestId)) throw new Error("Search cancelled");
    const result = {
      total,
      index: "chess_db WASM",
      legacy: 0,
      moves: [...counts]
        .map(([move, stats]) => ({ ...indexedMove(args.fen, move)!, ...stats }))
        .sort((a, b) => b.games - a.games),
    };
    this.referenceTrees.set(cacheKey, result);
    if (this.referenceTrees.size > 64) this.referenceTrees.delete(this.referenceTrees.keys().next().value!);
    return result;
  }
  async export(args: { db: string; ids?: string[]; search?: Search; sort?: GameSort }) {
    const segments = await this.segments(args.db),
      lists = await this.selected(args.db, args.search || {}, segments);
    const wanted = args.ids ? new Set(args.ids) : null,
      parts: BlobPart[] = [];
    if (args.sort) {
      const order = await this.orderedRows(args.db, segments, args.search || {}, lists, args.sort);
      // Retain cheap immutable Blob handles and offsets, not every decoded game.
      // A globally sorted export may alternate source segments for every row.
      // Evicting/re-reading their raw bytes would turn a linear export quadratic.
      const sources = new Map<number, { pgn: Blob; offsets: number[] | Uint32Array; lengths: number[] | Uint32Array }>();
      let batch: BlobPart[] = [];
      for (let at = 0; at < order.length; at += 2) {
        const j = order[at], row = order[at + 1], segment = segments[j];
        if (wanted && !wanted.has(gameId(segment, row))) continue;
        let source = sources.get(j);
        if (!source) {
          const block = await this.block(segment), meta = await this.headers(segment, block);
          source = { pgn: block.pgn, offsets: meta.offsets, lengths: meta.lengths };
          if (segment.legacyEncoding) {
            const bytes = new Uint8Array(await block.pgn.arrayBuffer());
            const offsets = new Uint32Array(meta.offsets.length), lengths = new Uint32Array(meta.offsets.length);
            const converted: BlobPart[] = [], encoder = new TextEncoder();
            let cursor = 0;
            for (const i of lists[j]) {
              const encoded = encoder.encode(mixedText(bytes.subarray(meta.offsets[i], meta.offsets[i] + meta.lengths[i])));
              offsets[i] = cursor; lengths[i] = encoded.length; cursor += encoded.length;
              converted.push(encoded);
            }
            source = { pgn: new Blob(converted), offsets, lengths };
          }
          sources.set(j, source);
        }
        const a = source.offsets[row], z = a + source.lengths[row];
        batch.push(source.pgn.slice(a, z), "\n\n");
        if (batch.length >= 2000) { parts.push(new Blob(batch)); batch = []; }
      }
      if (batch.length) parts.push(new Blob(batch));
      return new Blob(parts, { type: "application/x-chess-pgn" });
    }
    for (const [j, s] of segments.entries()) {
      const rows = lists[j].filter((i) => !wanted || wanted.has(gameId(s, i)));
      if (!rows.length) continue;
      const b = await this.block(s),
        c = await this.headers(s, b);
      // Exports and the clipboard are UTF-8, even when source files mix encodings.
      const appendRange = async (start: number, end: number) => {
        const raw = b.pgn.slice(start, end);
        if (s.legacyEncoding === false) parts.push(raw, "\n\n");
        else {
          const bytes = new Uint8Array(await raw.arrayBuffer());
          parts.push(new Blob([mixedText(bytes)]), "\n\n");
        }
      };
      // Merge neighbouring byte ranges, avoiding millions of tiny Blob parts.
      let start = -1,
        end = 0;
      for (const i of rows) {
        const a = c.offsets[i],
          z = a + c.lengths[i];
        if (start >= 0 && a === end) end = z;
        else {
          if (start >= 0) await appendRange(start, end);
          start = a;
          end = z;
        }
      }
      if (start >= 0) await appendRange(start, end);
    }
    return new Blob(parts, { type: "application/x-chess-pgn" });
  }
  async players(args: { db: string; text: string }, id: number) {
    const lookup = new PlayerLookup(args.text);
    if (lookup.text.length < 2) return lookup.result();
    const segments = await this.segments(args.db);
    const lists = await this.selected(args.db, lookup.search, segments, id);
    for (const [j, segment] of segments.entries()) {
      if (this.stopped(id)) throw new Error("Player lookup cancelled");
      if (!lists[j].length) continue;
      const catalog = await this.headers(segment);
      for (let n = 0; n < lists[j].length; n++) {
        if (n % 4096 === 0) {
          await yieldTask();
          if (this.stopped(id)) throw new Error("Player lookup cancelled");
        }
        const row = lists[j][n];
        lookup.add(value(catalog, "White", row), value(catalog, "Black", row));
      }
    }
    return lookup.result();
  }
  async stats(args: { db: string; search?: Search }) {
    const segments = await this.segments(args.db), lists = await this.selected(args.db, args.search || {}, segments);
    const stats = new Statistics();
    for (const [j, segment] of segments.entries()) {
      if (!lists[j].length) continue;
      const catalog = await this.headers(segment);
      for (const row of lists[j]) stats.add((name) => value(catalog, name, row), gameId(segment, row));
    }
    return stats.result();
  }
  async preparation(args: PreparationRequest, id: number) {
    const report = new Preparation(args), segments = await this.segments(args.db);
    const lists = await this.selected(args.db, args.search || {}, segments, id);
    for (const [j, segment] of segments.entries()) {
      if (this.stopped(id)) throw new Error("Preparation cancelled");
      if (!lists[j].length) continue;
      const catalog = await this.headers(segment);
      const inferred = await this.openings(segment, catalog, lists[j], id);
      for (let n = 0; n < lists[j].length; n++) {
        if (n % 4096 === 0) {
          await yieldTask();
          if (this.stopped(id)) throw new Error("Preparation cancelled");
        }
        const row = lists[j][n];
        report.add((name) => value(catalog, name, row), gameId(segment, row), inferred[row]);
      }
      this.progress(id, `Reading opening history · ${j + 1} of ${segments.length} batches`, j + 1, segments.length);
    }
    return report.result();
  }
  async import(
    id: number,
    args: {
      db: string;
      files?: File[];
      text?: string;
      skipDuplicates?: boolean;
      importWorkers?: number;
    },
  ) {
    const started = performance.now(),
      files = args.files || [new File([args.text || ""], "Clipboard.pgn")];
    const total = files.reduce((n, f) => n + f.size, 0);
    let imported = 0,
      skipped = 0,
      rejectedCount = 0,
      legacyEncodingGames = 0,
      seen = 0,
      read = 0;
    let nativeMs = 0,
      storageMs = 0;
    const nativeStages: Record<string, number> = {};
    let firstId: string | undefined;
    const rejected: { game: number; error: string; pgn: string }[] = [];
    // One numeric reference per fingerprint, without retaining parsed game trees.
    const fingerprints = new Map<string, number>();
    const origins: { start: number; segment: Segment }[] = [];
    let ordinals = 0;
    const sourceCache = new Map<string, { bytes: Uint8Array; meta: Catalog }>();
    const duplicateRaw = async (ref: Ref) => {
      const key = ref.segment.id + ":" + ref.segment.version;
      let source = sourceCache.get(key);
      if (!source) {
        const block = await this.block(ref.segment);
        source = {
          bytes: new Uint8Array(await block.pgn.arrayBuffer()),
          meta: await this.headers(ref.segment, block),
        };
        sourceCache.set(key, source);
        if (sourceCache.size > 4)
          sourceCache.delete(sourceCache.keys().next().value!);
      }
      return mixedText(
        source.bytes.subarray(
          source.meta.offsets[ref.row],
          source.meta.offsets[ref.row] + source.meta.lengths[ref.row],
        ),
      );
    };
    const remember = (s: Segment, hashes: string[]) => {
      origins.push({ start: ordinals, segment: s });
      hashes.forEach((h, i) => {
        if (s.active[i]) fingerprints.set(h, ordinals + i);
      });
      ordinals += hashes.length;
    };
    if (args.skipDuplicates)
      for (const s of await this.segments(args.db))
        remember(s, (await this.headers(s)).hashes);
    const origin = (ordinal: number): Ref => {
      let lo = 0,
        hi = origins.length;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >>> 1;
        if (origins[mid].start <= ordinal) lo = mid;
        else hi = mid;
      }
      return { segment: origins[lo].segment, row: ordinal - origins[lo].start };
    };
    let workersUsed = 1;
    try {
      for (const file of files) {
        const workers =
          args.importWorkers === undefined
            ? importWorkerCount(file.size)
            : Math.max(
                1,
                Math.min(MAX_IMPORT_WORKERS, Math.floor(args.importWorkers) || 1),
              );
        workersUsed = Math.max(workersUsed, workers);
        let time = performance.now();
        for await (const { source: bytes, built } of importBatches(
          file,
          this.native,
          workers,
          () => this.stopped(id),
        )) {
          nativeMs += performance.now() - time;
          for (const [stage, ms] of Object.entries(built.timings || {}))
            nativeStages[stage] = (nativeStages[stage] || 0) + ms;
          const { meta } = built;
          const sid = crypto.randomUUID(),
            n = meta.games.length;
          const segment: Segment = {
            id: sid,
            db: args.db,
            version: 1,
            start: 0,
            count: 0,
            active: new Uint8Array(n),
            revisions: new Uint32Array(n).fill(1),
            orders: new Float64Array(n),
            filter: new Blob([built.filter as Uint8Array<ArrayBuffer>]),
            legacyEncoding: meta.games.some((g) => g.legacy),
          };
          const source = new Blob([bytes]),
            local = new Map<string, number>();
          let changedActive = false;
          for (const [i, g] of meta.games.entries()) {
            seen++;
            legacyEncodingGames += Number(g.legacy);
            if (g.error) {
              rejectedCount++;
              if (rejected.length < 100)
                rejected.push({
                  game: seen,
                  error: g.error,
                  pgn: mixedText(bytes.subarray(g.offset, g.offset + g.length)),
                });
              continue;
            }
            if (args.skipDuplicates) {
              const previous = local.get(g.fingerprint),
                prior = fingerprints.get(g.fingerprint);
              if (previous !== undefined || prior !== undefined) {
                const other =
                  previous !== undefined
                    ? mixedText(
                        bytes.subarray(
                          meta.games[previous].offset,
                          meta.games[previous].offset +
                            meta.games[previous].length,
                        ),
                      )
                    : await duplicateRaw(origin(prior!));
                // Fingerprints only select candidates; compare canonical games before discarding data.
                const current = mixedText(
                  bytes.subarray(g.offset, g.offset + g.length),
                );
                let identical = other.trim() === current.trim();
                if (!identical) {
                  try {
                    identical =
                      serializeGame(parseGame(other)) ===
                      serializeGame(parseGame(current));
                  } catch {
                    // An editor/parser difference must not abort a native import
                    // or discard an unverified duplicate. Keep both source games.
                  }
                }
                if (identical) {
                  skipped++;
                  changedActive = true;
                  continue;
                }
              }
            }
            local.set(g.fingerprint, i);
            segment.active[i] = 1;
            segment.count++;
          }
          if (segment.count) {
            segment.trees =
              built.trees && !changedActive
                ? built.trees
                : commonTrees(built.bytes, segment.active);
            const block: Block = {
              id: sid,
              version: segment.version,
              pgn: source,
              index: built.index,
              scout: built.scout,
              catalog: built.catalog || (await packed(catalog(meta.games))),
            };
            const storedSegment = await storeBinary(segment);
            const storedBlock = await storeBinary(block);
            const saving = performance.now(),
              db = await this.open(),
              tx = db.transaction(
                ["nativeSegments", "nativeBlocks", "libraries"],
                "readwrite",
              ),
              completion = finished(tx);
            const libs = tx.objectStore("libraries"),
              lib: BulkLibrary = await request(libs.get(args.db));
            if (!lib || (lib.count && lib.storage !== "native-v1")) {
              tx.abort();
              await completion.catch(() => {});
              throw new Error(
                "Database changed during import; reopen it and retry.",
              );
            }
            segment.start = lib.nextOrder || 0;
            let order = segment.start;
            segment.active.forEach((active, i) => {
              segment.orders[i] = active ? order++ : -1;
            });
            tx.objectStore("nativeSegments").put({ ...segment, filter: storedSegment.filter });
            tx.objectStore("nativeBlocks").put(storedBlock);
            libs.put({
              ...lib,
              storage: "native-v1",
              generation: (lib.generation || 0) + 1,
              count: lib.count + segment.count,
              nextOrder: order,
            });
            await completion;
            storageMs += performance.now() - saving;
            imported += segment.count;
            firstId ||= gameId(
              segment,
              segment.active.findIndex((a) => !!a),
            );
            if (args.skipDuplicates)
              remember(
                segment,
                meta.games.map((g) => g.fingerprint),
              );
            this.invalidate(args.db);
          }
          read += meta.consumed;
          this.progress(
            id,
            `Imported ${imported.toLocaleString()} games`,
            read,
            total,
          );
          await yieldTask();
          time = performance.now();
        }
        if (this.stopped(id)) break;
      }
    } catch (error) { throw new Error(importFailure(error, imported)); }
    return {
      imported,
      skipped,
      rejectedCount,
      rejected,
      legacyEncodingGames,
      firstId,
      cancelled: this.stopped(id),
      timings: {
        workers: workersUsed,
        nativeMs,
        nativeStages,
        storageMs,
        totalMs: performance.now() - started,
      },
    };
  }
  async save(args: {
    db: string;
    id?: string;
    revision?: number;
    pgn: string;
  }) {
    // Apply the same strict parser/serializer used by the editor, before native indexing.
    const pgn = serializeGame(parseGame(args.pgn));
    if (!args.id) {
      const result = await this.import(-1, { db: args.db, text: pgn });
      if (result.imported !== 1)
        throw new Error(result.rejected[0]?.error || "Game could not be saved");
      return this.get(result.firstId!);
    }
    const ref = unpack(args.id),
      s = await this.read<Segment>("nativeSegments", ref.segment);
    if (
      !s ||
      s.db !== args.db ||
      !s.active[ref.row] ||
      s.revisions[ref.row] !== args.revision
    )
      throw new Error(
        "This game changed in another tab. Reopen it before replacing.",
      );
    const b = await this.block(s),
      c = await this.headers(s, b),
      parts: BlobPart[] = [];
    for (let i = 0; i < s.active.length; i++)
      parts.push(
        i === ref.row
          ? pgn
          : b.pgn.slice(c.offsets[i], c.offsets[i] + c.lengths[i]),
        "\n\n",
      );
    const source = new Blob(parts),
      built = await this.native.build(
        new Uint8Array(await source.arrayBuffer()),
        true,
      );
    if (
      built.meta.games.length !== s.active.length ||
      built.meta.games[ref.row].error
    )
      throw new Error(
        built.meta.games[ref.row]?.error || "Edited batch could not be indexed",
      );
    const next = {
      ...s,
      trees: commonTrees(built.bytes, s.active),
      version: s.version + 1,
      revisions: s.revisions.slice(),
      filter: new Blob([built.filter as Uint8Array<ArrayBuffer>]),
    };
    next.revisions[ref.row]++;
    await this.replace(s, next, {
      id: s.id,
      version: next.version,
      pgn: source,
      index: built.index,
      scout: built.scout,
      catalog: await packed(catalog(built.meta.games)),
    });
    return this.get(args.id);
  }
  async editHeaders(id: number, args: HeaderEditRequest): Promise<HeaderEditResult> {
    const change = validateHeaderChange(args.change), segments = await this.segments(args.db);
    const wanted = args.ids ? new Set(args.ids) : null;
    let updated = 0, matched = 0;
    try {
      // Freeze membership before editing a field used by the current filter.
      const selected = (await this.selected(args.db, args.search || {}, segments, id))
        .map((rows, index) => rows.filter((row) => !wanted || wanted.has(gameId(segments[index], row))));
      matched = selected.reduce((sum, rows) => sum + rows.length, 0);
      for (const [index, s] of segments.entries()) {
        if (this.stopped(id)) break;
        const rows = new Set(selected[index]);
        if (!rows.size) continue;
        const b = await this.block(s), c = await this.headers(s, b), bytes = new Uint8Array(await b.pgn.arrayBuffer()), parts: BlobPart[] = [], changed: number[] = [];
        for (let row = 0; row < s.active.length; row++) {
          if (row % 256 === 0) await yieldTask();
          if (this.stopped(id)) break;
          const source = b.pgn.slice(c.offsets[row], c.offsets[row] + c.lengths[row]);
          if (rows.has(row)) {
            const pgn = mixedText(bytes.subarray(c.offsets[row], c.offsets[row] + c.lengths[row])), next = changePgnHeader(pgn, change);
            if (pgn !== next) changed.push(row);
            parts.push(next);
          } else parts.push(source);
          parts.push("\n\n");
        }
        if (this.stopped(id)) break;
        if (!changed.length) continue;
        const source = new Blob(parts), built = await this.native.build(new Uint8Array(await source.arrayBuffer()), true);
        if (built.meta.games.length !== s.active.length || built.meta.games.some((g, row) => s.active[row] && g.error))
          throw new Error("Edited batch could not be indexed; that batch was left unchanged");
        if (this.stopped(id)) break;
        const next = { ...s, version: s.version + 1, revisions: s.revisions.slice(),
          trees: commonTrees(built.bytes, s.active), filter: new Blob([built.filter as Uint8Array<ArrayBuffer>]) };
        for (const row of changed) next.revisions[row]++;
        await this.replace(s, next, { id: s.id, version: next.version, pgn: source, index: built.index,
          scout: built.scout, catalog: await packed(catalog(built.meta.games)) });
        updated += changed.length;
        this.progress(id, `Updated ${updated.toLocaleString()} game headers`, updated, matched);
        await yieldTask();
      }
    } catch (error) {
      if (!this.stopped(id)) throw new Error(`${updated.toLocaleString()} game headers updated before stopping. ${error instanceof Error ? error.message : String(error)}`);
    }
    return { updated, matched, cancelled: this.stopped(id) };
  }
  private async replace(old: Segment, next: Segment, block: Block) {
    const storedNext = await storeBinary(next);
    const storedBlock = await storeBinary(block);
    const db = await this.open(),
      tx = db.transaction(
        ["nativeSegments", "nativeBlocks", "libraries"],
        "readwrite",
      ),
      completion = finished(tx);
    const current: Segment = await request(
      tx.objectStore("nativeSegments").get(old.id),
    );
    if (!current || current.version !== old.version) {
      tx.abort();
      await completion.catch(() => {});
      throw new Error(
        "This database changed in another tab. Reopen and retry.",
      );
    }
    const lib: BulkLibrary = await request(
      tx.objectStore("libraries").get(old.db),
    );
    tx.objectStore("nativeSegments").put(storedNext);
    tx.objectStore("nativeBlocks").put(storedBlock);
    tx.objectStore("libraries").put({
      ...lib,
      count: lib.count + next.count - old.count,
      generation: (lib.generation || 0) + 1,
    });
    await completion;
    this.invalidate(old.db);
  }
  /** Prepare all affected segments, then publish games, indexes and recovery
   * records in one transaction. A merge may span several native batches. */
  async maintain(args: MaintenanceChange) {
    const library = await this.library(args.db);
    if (!library) throw new Error("Database no longer exists");
    const groups = new Map<string, { game: GameRecord; action: "remove" | "restore" | "purge" }[]>();
    for (const action of ["remove", "restore", "purge"] as const)
      for (const game of args[action] || []) {
        if (nativeLibrary(game.id) !== args.db || game.db !== args.db) throw new Error(maintenanceConflict);
        const ref = unpack(game.id), list = groups.get(ref.segment) || [];
        list.push({ game, action }); groups.set(ref.segment, list);
      }
    const changes: { old?: Segment; next: Segment; block: Block }[] = [];
    for (const [sid, edits] of groups) {
      const old = await this.read<Segment>("nativeSegments", sid);
      if (!old || old.db !== args.db) throw new Error(maintenanceConflict);
      let block = await this.block(old);
      const next = { ...old, version: old.version + 1, active: old.active.slice(), revisions: old.revisions.slice() };
      const purged = new Set<number>();
      for (const { game, action } of edits) {
        const row = unpack(game.id).row, active = action === "remove";
        if (!!old.active[row] !== active || old.revisions[row] !== game.revision + (active ? 0 : 1))
          throw new Error(maintenanceConflict);
        next.revisions[row]++;
        if (action === "purge") purged.add(row);
        else { next.active[row] = action === "restore" ? 1 : 0; next.count += action === "restore" ? 1 : -1; }
      }
      if (purged.size) {
        const meta = await this.headers(old, block), parts: BlobPart[] = [];
        for (let row = 0; row < old.active.length; row++)
          parts.push(purged.has(row) ? '[Event "Purged game"]\n\n*' : block.pgn.slice(meta.offsets[row], meta.offsets[row] + meta.lengths[row]), "\n\n");
        const pgn = new Blob(parts), built = await this.native.build(new Uint8Array(await pgn.arrayBuffer()), true);
        if (built.meta.games.length !== old.active.length || built.meta.games.some((game, row) => (next.active[row] || purged.has(row)) && game.error))
          throw new Error("Unable to compact this batch; Trash was kept.");
        next.filter = new Blob([built.filter as Uint8Array<ArrayBuffer>]);
        block = { ...block, pgn, index: built.index, scout: built.scout, catalog: await packed(catalog(built.meta.games)) };
      }
      next.trees = commonTrees(new Uint8Array(await block.index.arrayBuffer()), next.active);
      changes.push({ old, next, block: { ...block, version: next.version } });
    }
    let appended: GameRecord | undefined;
    if (args.append !== undefined) {
      const pgn = serializeGame(parseGame(args.append)), bytes = new TextEncoder().encode(pgn);
      const built = await this.native.build(bytes, true);
      if (built.meta.games.length !== 1 || built.meta.games[0].error) throw new Error("Merged game could not be indexed");
      const start = library.nextOrder || 0, sid = crypto.randomUUID();
      const next: Segment = { id: sid, db: args.db, version: 1, start, count: 1,
        active: new Uint8Array([1]), revisions: new Uint32Array([1]), orders: new Float64Array([start]),
        filter: new Blob([built.filter as Uint8Array<ArrayBuffer>]), trees: commonTrees(built.bytes, new Uint8Array([1])) };
      const meta = catalog(built.meta.games);
      const block: Block = { id: sid, version: 1, pgn: new Blob([bytes]), index: built.index, scout: built.scout, catalog: await packed(meta) };
      appended = { ...brief({ segment: next, row: 0 }, meta), pgn, positions: [], fingerprint: meta.hashes[0], nameGrams: [] };
      changes.push({ next, block });
    }
    const stored = [];
    for (const change of changes) stored.push({ ...change, next: await storeBinary(change.next), block: await storeBinary(change.block) });
    if (args.requestId !== undefined && this.stopped(args.requestId)) throw new Error("Maintenance cancelled before saving this batch.");
    const database = await this.open(), tx = database.transaction(["nativeSegments", "nativeBlocks", "libraries", "trash"], "readwrite"), completion = finished(tx);
    try {
      const libs = tx.objectStore("libraries"), current: BulkLibrary = await request(libs.get(args.db));
      if (!current || current.storage !== "native-v1" || (current.generation || 0) !== (library.generation || 0)) throw new Error(maintenanceConflict);
      checkDatabaseWrite(current, "maintenance", args);
      for (const { old } of stored) if (old) {
        const actual: Segment | undefined = await request(tx.objectStore("nativeSegments").get(old.id));
        if (!actual || actual.version !== old.version) throw new Error(maintenanceConflict);
      }
      for (const key of args.consume || []) {
        const entry = await request(tx.objectStore("trash").get(key));
        if (!entry || entry.db !== args.db) throw new Error("This Trash entry changed. Refresh Trash and try again.");
        tx.objectStore("trash").delete(key);
      }
      for (const entry of args.trash || []) tx.objectStore("trash").add({ ...entry,
        ...(entry.kind === "merge" && appended ? { replacement: { id: appended.id, revision: appended.revision } } : {}) });
      for (const change of stored) {
        tx.objectStore("nativeSegments").put(change.next); tx.objectStore("nativeBlocks").put(change.block);
      }
      libs.put({ ...current, count: current.count - (args.remove?.length || 0) + (args.restore?.length || 0) + Number(!!appended),
        nextOrder: (current.nextOrder || 0) + Number(!!appended), generation: (current.generation || 0) + 1 });
      await completion;
    } catch (error) { try { tx.abort(); } catch { /* Already aborted. */ } await completion.catch(() => {}); throw error; }
    this.invalidate(args.db);
    return appended;
  }
  async reindex(id: number, db: string) {
    const segments = await this.segments(db);
    let indexed = 0;
    for (const s of segments) {
      if (this.stopped(id)) break;
      const b = await this.block(s),
        built = await this.native.build(
          new Uint8Array(await b.pgn.arrayBuffer()),
          true,
        );
      if (
        built.meta.games.length !== s.active.length ||
        built.meta.games.some((g, i) => s.active[i] && g.error)
      )
        throw new Error(
          "Rebuild rejected a saved game; the existing index has been retained.",
        );
      if (this.stopped(id)) break;
      await this.replace(
        s,
        {
          ...s,
          trees: commonTrees(built.bytes, s.active),
          version: s.version + 1,
          filter: new Blob([built.filter as Uint8Array<ArrayBuffer>]),
        },
        {
          ...b,
          version: s.version + 1,
          index: built.index,
          scout: built.scout,
          catalog: await packed(catalog(built.meta.games)),
        },
      );
      indexed += s.count;
      this.progress(
        id,
        `Indexed ${indexed.toLocaleString()} games`,
        indexed,
        segments.reduce((n, s) => n + s.count, 0),
      );
      await yieldTask();
    }
    return { indexed, cancelled: this.stopped(id) };
  }
  async duplicates(db: string) {
    const groups = new Map<string, Ref[]>();
    for (const s of await this.segments(db)) {
      const c = await this.headers(s);
      c.hashes.forEach((h, row) => {
        if (s.active[row]) {
          const refs = groups.get(h) || [];
          refs.push({ segment: s, row });
          groups.set(h, refs);
        }
      });
    }
    const duplicates: { id: string; title: string }[][] = [];
    for (const refs of groups.values())
      if (refs.length > 1) {
        const canonical = new Map<string, { id: string; title: string }[]>();
        for (const ref of refs) {
          const c = await this.headers(ref.segment),
            key = serializeGame(parseGame(await this.raw(ref, c))),
            list = canonical.get(key) || [];
          list.push({
            id: gameId(ref.segment, ref.row),
            title: `${value(c, "White", ref.row)} — ${value(c, "Black", ref.row)}, ${value(c, "Date", ref.row)}`,
          });
          canonical.set(key, list);
        }
        for (const list of canonical.values())
          if (list.length > 1) duplicates.push(list);
      }
    return duplicates;
  }
  async duplicateMetadata(id: number, db: string, search: Search, visit: (game: ReturnType<typeof brief>) => void) {
    const segments = await this.segments(db), selected = await this.selected(db, search, segments, id);
    let scanned = 0;
    for (const [index, segment] of segments.entries()) {
      if (this.stopped(id)) break;
      const meta = await this.headers(segment);
      for (const row of selected[index]) {
        if (this.stopped(id)) break;
        visit(brief({ segment, row }, meta)); scanned++;
        if (scanned % 256 === 0) { this.progress(id, `Checking duplicate candidates: ${scanned.toLocaleString()} games`, scanned); await yieldTask(); }
      }
    }
    return scanned;
  }
}
