import { storeBinary, readBinary, storageError } from "./storage-binary";
import { maintenanceConflict, trashEntry, trashSummary, type TrashEntry, type MaintenanceChange } from "./maintenance";
import { duplicateBucket, duplicateIdentity, canonicalDuplicate, previewDuplicateMerge, type DuplicateMember, type DuplicateGroup, type DuplicateScan } from "./duplicates";
import { checkDatabaseWrite } from "./database-policy";
import { validateTwicManifest, type TwicManifest } from "./twic-manifest";
import { validLumbrasRelease, type LumbrasRelease } from "./lumbras-release";
import { changePgnHeader, validateHeaderChange, type HeaderEditRequest, type HeaderEditResult } from "./header-edit";
import { Statistics } from "./statistics";
import { PlayerLookup } from "./player-lookup";
import { GameOpeningClassifier, classifiedCode } from "./opening-classifier";
import { Preparation } from "./preparation";
import { playerNames } from "./report-filters";
import { navigationIndex } from "./game-navigation";
import { BulkDatabase, nativeLibrary } from "./bulk-database";
import { ScoutIndex } from "./scout-index";
import { parseScoutQuery } from "./scout-query";
import { scoutOffsets } from "./scoutfish";
import { gameColumns, gameSortValue, compareGameValues, type GameSort } from "./game-sort";
import { importFailure } from "./import-error";
import { addReferenceDetails, emptyReferenceDetails, type ReferenceDetails } from "./reference-details";
import {
  type GameRecord,
  type GameTree,
  type Library,
  type Search,
  parseGame,
  serializeGame,
  mainline,
  positionKey,
  matches,
  hasSearchFilters,
  nameGrams,
} from "./model";
import { PgnByteStream } from "./pgn-stream";
import {
  ChessDbIndex,
  indexedMove,
  type PositionChunk,
  type IndexHit,
} from "./chessdb";
const positionIndex = new ChessDbIndex();
const openingClassifier = new GameOpeningClassifier();
// Only retain the legal replay while preparing a write; never persist the tree
// or replay every move a second time just to construct its native index.
const preparedTrees = new WeakMap<GameRecord, GameTree>();
interface ImportTimings {
  preparationMs: number;
  replayMs: number;
  serializationMs: number;
  fingerprintMs: number;
  metadataMs: number;
  indexMs: number;
  storageMs: number;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent) => void) | null;
  postMessage: (data: unknown) => void;
};
const cancelled = new Set<number>();
const requests = new Set<number>();
const req = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(readBinary<T>(request.result));
    request.onerror = () => reject(request.error);
  });
const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error || new Error("Storage transaction aborted"));
    tx.onerror = (event) => reject(storageError(tx, event));
  });
let dbPromise: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  if (!dbPromise)
    dbPromise = new Promise((resolve, reject) => {
      const r = indexedDB.open("chesswizard-freebase", 8);
      r.onupgradeneeded = (e) => {
        const d = r.result;
        if (e.oldVersion < 8) {
          const trash = d.createObjectStore("trash", { keyPath: "id" });
          trash.createIndex("db", "db");
          trash.createIndex("dbDeleted", ["db", "deletedAt"]);
        }
        if (e.oldVersion < 7) d.createObjectStore("scoutIndexes", { keyPath: "id" }).createIndex("db", "db");
        if (e.oldVersion < 1) {
          d.createObjectStore("libraries", { keyPath: "id" });
          const g = d.createObjectStore("games", { keyPath: "id" });
          g.createIndex("db", "db");
          g.createIndex("white", ["db", "white"]);
          g.createIndex("black", ["db", "black"]);
          g.createIndex("date", ["db", "date"]);
          g.createIndex("eco", ["db", "eco"]);
          g.createIndex("result", ["db", "result"]);
          g.createIndex("positions", "positions", { multiEntry: true });
          g.createIndex("fingerprint", ["db", "fingerprint"]);
        }
        if (e.oldVersion < 2) {
          const g = r.transaction!.objectStore("games");
          g.createIndex("order", ["db", "order"]);
          g.createIndex("nameGrams", "nameGrams", { multiEntry: true });
          const cursor = g.openCursor();
          let ordinal = 0;
          cursor.onsuccess = () => {
            const c = cursor.result;
            if (c) {
              c.update({
                ...c.value,
                order: ++ordinal,
                nameGrams: nameGrams(c.value.db, c.value.headers),
              });
              c.continue();
            }
          };
          const libs = r.transaction!.objectStore("libraries");
          const l = libs.openCursor();
          l.onsuccess = () => {
            const c = l.result;
            if (c) {
              c.update({ ...c.value, nextOrder: Date.now() });
              c.continue();
            }
          };
        }
        if (e.oldVersion < 3) {
          const chunks = d.createObjectStore("positionChunks", {
            keyPath: "id",
          });
          chunks.createIndex("db", "db");
          chunks.createIndex("keys", "keys", { multiEntry: true });
          r.transaction!.objectStore("games").createIndex(
            "positionChunk",
            "positionChunk",
          );
        }
        if (e.oldVersion < 4) {
          const games = r.transaction!.objectStore("games");
          games.createIndex("legacyPositions", "legacyPositions", {
            multiEntry: true,
          });
          const cursor = games.openCursor();
          cursor.onsuccess = () => {
            const c = cursor.result;
            if (c) {
              if (!c.value.positionChunk)
                c.update({ ...c.value, legacyPositions: c.value.positions });
              c.continue();
            }
          };
        }
        if (e.oldVersion < 6) {
          const segments = d.createObjectStore("nativeSegments", {
            keyPath: "id",
          });
          segments.createIndex("db", "db");
          d.createObjectStore("nativeBlocks", { keyPath: "id" });
        }
        if (e.oldVersion < 5) {
          // Native chunks now own position lookup. Keep FEN arrays only for
          // collision verification, without a second full-position DB index.
          const games = r.transaction!.objectStore("games");
          if (games.indexNames.contains("positions"))
            games.deleteIndex("positions");
        }
      };
      r.onsuccess = () => {
        r.result.onversionchange = () => r.result.close();
        resolve(r.result);
      };
      r.onerror = () => reject(r.error);
      r.onblocked = () =>
        reject(
          new Error("Close older Freebase tabs to update browser storage."),
        );
    });
  return dbPromise;
}
function progress(
  id: number,
  message: string,
  current?: number,
  total?: number,
) {
  ctx.postMessage({ id, progress: { message, current, total } });
}
async function create(name: string, readOnly = false, study = false): Promise<Library> {
  const library = {
    id: crypto.randomUUID(),
    name: name.trim() || "Untitled database",
    created: Date.now(),
    count: 0,
    nextOrder: 0,
    readOnly,
    ...(study ? {study: true} : {}),
  };
  const db = await open();
  const tx = db.transaction("libraries", "readwrite");
  tx.objectStore("libraries").put(library);
  await done(tx);
  return library;
}
async function deleteDatabase(libraryId: string) {
  if (!libraryId) throw new Error("Choose a database to delete.");
  const db = await open();
  const tx = db.transaction(
    ["libraries", "games", "positionChunks", "nativeSegments", "nativeBlocks", "scoutIndexes", "trash"],
    "readwrite",
  );
  const completion = done(tx);
  // Delete by indexed keys, without reading every game or loading native PGN
  // blobs into memory. Games, indexes and metadata disappear atomically.
  for (const name of ["games", "positionChunks", "nativeSegments", "scoutIndexes", "trash"]) {
    const store = tx.objectStore(name);
    const cursor = store.index("db").openKeyCursor(IDBKeyRange.only(libraryId));
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (!entry) return;
      store.delete(entry.primaryKey);
      if (name === "nativeSegments")
        tx.objectStore("nativeBlocks").delete(entry.primaryKey);
      entry.continue();
    };
  }
  tx.objectStore("libraries").delete(libraryId);
  await completion;
  bulk.refresh(libraryId);
  return true;
}
async function record(
  db: string,
  pgn: string,
  timings?: ImportTimings,
): Promise<GameRecord> {
  const started = timings ? performance.now() : 0;
  const tree = parseGame(pgn);
  const replayed = timings ? performance.now() : 0;
  if (timings) timings.replayMs += replayed - started;
  const h = tree.headers;
  const canonical = serializeGame(tree);
  const serialized = timings ? performance.now() : 0;
  if (timings) timings.serializationMs += serialized - replayed;
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  const fingerprint = Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const hashed = timings ? performance.now() : 0;
  if (timings) timings.fingerprintMs += hashed - serialized;
  const next: GameRecord = {
    id: crypto.randomUUID(),
    db,
    pgn,
    headers: h,
    revision: 1,
    white: h.White.toLocaleLowerCase(),
    black: h.Black.toLocaleLowerCase(),
    event: h.Event.toLocaleLowerCase(),
    date: h.Date,
    eco: (h.ECO || "").toUpperCase(),
    result: h.Result,
    whiteElo: Number(h.WhiteElo) || 0,
    blackElo: Number(h.BlackElo) || 0,
    plies: mainline(tree).length,
    positions: [
      ...new Set(
        tree.nodes.map(
          (n) => db + "|" + n.fen.split(" ").slice(0, 4).join(" "),
        ),
      ),
    ],
    fingerprint,
    order: 0,
    nameGrams: nameGrams(db, h),
  };
  preparedTrees.set(next, tree);
  if (timings) timings.metadataMs += performance.now() - hashed;
  return next;
}
async function writeBatch(
  libraryId: string,
  games: GameRecord[],
  skipDuplicates: boolean,
  timings?: ImportTimings,
): Promise<number> {
  if (!games.length) return 0;
  const start = timings ? performance.now() : 0;
  const chunk = await positionIndex.build(
    libraryId,
    games.map((g) => ({ ...g, tree: preparedTrees.get(g) })),
  );
  const storedChunk = await storeBinary(chunk);
  const indexed = timings ? performance.now() : 0;
  if (timings) timings.indexMs += indexed - start;
  const db = await open();
  const tx = db.transaction(
    ["games", "libraries", "positionChunks"],
    "readwrite",
  );
  const completion = done(tx);
  const libs = tx.objectStore("libraries"),
    store = tx.objectStore("games");
  const lib: Library = await req(libs.get(libraryId));
  if (!lib) {
    tx.abort();
    await completion;
    throw new Error("Database no longer exists");
  }
  const existing = skipDuplicates
    ? await Promise.all(
        games.map((game) =>
          req(store.index("fingerprint").count([libraryId, game.fingerprint])),
        ),
      )
    : [];
  const seen = new Set<string>();
  let added = 0;
  for (const [i, game] of games.entries()) {
    if (skipDuplicates && (existing[i] || seen.has(game.fingerprint))) continue;
    seen.add(game.fingerprint);
    game.order = (lib.nextOrder || lib.count) + added;
    game.positionChunk = chunk.id;
    store.add(game);
    added++;
  }
  libs.put({
    ...lib,
    count: lib.count + added,
    nextOrder: (lib.nextOrder || lib.count) + added,
  });
  if (added) tx.objectStore("positionChunks").add(storedChunk);
  await completion;
  if (timings) timings.storageMs += performance.now() - indexed;
  return added;
}
async function importPgn(
  id: number,
  args: {
    db: string;
    files?: File[];
    text?: string;
    skipDuplicates?: boolean;
    profile?: boolean;
  },
) {
  const started = performance.now();
  const timings: ImportTimings | undefined = args.profile
    ? {
        preparationMs: 0,
        replayMs: 0,
        serializationMs: 0,
        fingerprintMs: 0,
        metadataMs: 0,
        indexMs: 0,
        storageMs: 0,
      }
    : undefined;
  let read = 0,
    imported = 0,
    skipped = 0,
    seen = 0,
    legacyEncodingGames = 0;
  const rejected: { game: number; error: string; pgn: string }[] = [];
  let rejectedCount = 0;
  const files = args.files || [new File([args.text || ""], "Clipboard.pgn")];
  const total = files.reduce((s, f) => s + f.size, 0);
  let batch: GameRecord[] = [];
  let batchChars = 0;
  const consume = async (parts: string[]) => {
    for (const pgn of parts) {
      if (cancelled.has(id)) break;
      seen++;
      const preparing = timings ? performance.now() : 0;
      try {
        batch.push(await record(args.db, pgn, timings));
        batchChars += pgn.length;
      } catch (e) {
        rejectedCount++;
        if (rejected.length < 100)
          rejected.push({ game: seen, error: String(e), pgn });
      } finally {
        if (timings) timings.preparationMs += performance.now() - preparing;
      }
      if (batch.length >= 100 || batchChars >= 256 * 1024) {
        const n = await writeBatch(
          args.db,
          batch,
          !!args.skipDuplicates,
          timings,
        );
        imported += n;
        skipped += batch.length - n;
        batch = [];
        batchChars = 0;
        progress(
          id,
          `Imported ${imported.toLocaleString()} games`,
          read,
          total,
        );
      }
    }
  };
  try {
    for (const file of files) {
      if (cancelled.has(id)) break;
      const splitter = new PgnByteStream();
      const reader = file.stream().getReader();
      try {
        while (!cancelled.has(id)) {
          const { value, done } = await reader.read();
          if (done) break;
          read += value.byteLength;
          await consume(splitter.push(value));
          progress(
            id,
            `Indexing ${file.name} · ${imported + batch.length} games`,
            read,
            total,
          );
        }
        if (!cancelled.has(id)) await consume(splitter.push(undefined, true));
        legacyEncodingGames += splitter.legacyGames;
      } finally {
        await reader.cancel();
        reader.releaseLock();
      }
    }
    const n = await writeBatch(args.db, batch, !!args.skipDuplicates, timings);
    imported += n;
    skipped += batch.length - n;
  } catch (error) { throw new Error(importFailure(error, imported)); }
  return {
    imported,
    skipped,
    rejectedCount,
    rejected,
    legacyEncodingGames,
    cancelled: cancelled.has(id),
    ...(timings
      ? { timings: { ...timings, totalMs: performance.now() - started } }
      : {}),
  };
}
function source(
  store: IDBObjectStore,
  db: string,
  q: Search,
): { source: IDBObjectStore | IDBIndex; range: IDBKeyRange } {
  for (const field of ["white", "black", "event"] as const)
    if ((field === "event" || !q.ignoreColors) && (q[field]?.trim().length || 0) >= 3)
      return {
        source: store.index("nameGrams"),
        range: IDBKeyRange.only(
          `${db}|${field}|${q[field]!.trim().toLocaleLowerCase().slice(0, 3)}`,
        ),
      };
  if (q.result)
    return {
      source: store.index("result"),
      range: IDBKeyRange.only([db, q.result]),
    };
  if (q.eco) {
    const p = q.eco.toUpperCase();
    return {
      source: store.index("eco"),
      range: IDBKeyRange.bound([db, p], [db, p + "\uffff"]),
    };
  }
  if (q.from || q.to)
    return {
      source: store.index("date"),
      range: IDBKeyRange.bound(
        [db, (q.from || "").replaceAll("-", ".")],
        [db, (q.to || "\uffff").replaceAll("-", ".")],
      ),
    };
  return {
    source: store.index("order"),
    range: IDBKeyRange.bound([db, 0], [db, Number.MAX_SAFE_INTEGER]),
  };
}
const scout = new ScoutIndex(open);
async function scanScout(dbId: string, q: Search, visit: (g: GameRecord) => void, requestId?: number) {
  parseScoutQuery(q.scout!);
  const candidates: GameRecord[] = [];
  await scan(dbId, { ...q, scout: undefined }, (g) => candidates.push(g), requestId);
  for (let i = 0; i < candidates.length; i++) {
    if (requestId !== undefined && cancelled.has(requestId)) throw new Error("Search cancelled");
    if (i % 32 === 0) {
      if (requestId !== undefined) progress(requestId, `Searching Scoutfish patterns · game ${i + 1} of ${candidates.length}`, i, candidates.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const g = candidates[i];
    const index = await scout.index(`game:${g.id}`, dbId, g.revision,
      async () => new TextEncoder().encode(g.pgn));
    const offsets = await scoutOffsets(index);
    if (offsets.length !== 1) throw new Error("A game could not be indexed by Scoutfish. Repair or reimport it before searching.");
    const offset = offsets[0];
    if ((await scout.search(index, q.scout!, [offset])).length) visit(g);
  }
}
async function scan(dbId: string, q: Search, visit: (g: GameRecord) => void, requestId?: number) {
  if (q.position) {
    await positionMatches(dbId, q, visit, requestId);
    return;
  }
  await scanStored(dbId, q, visit, requestId);
}
async function scanStored(
  dbId: string,
  q: Search,
  visit: (g: GameRecord) => void,
  requestId?: number,
) {
  if (q.openingCodes) {
    const index = await openingClassifier.ready();
    return scanStored(dbId, { ...q, openingCodes: undefined }, (game) => {
      if (q.openingCodes!.includes(classifiedCode((name) => game.headers[name] || "", openingClassifier.game(game, index)))) visit(game);
    }, requestId);
  }
  if (q.scout) return scanScout(dbId, q, visit, requestId);
  if (q.playerNames?.length) {
    // Use the existing player indexes for each explicitly selected identity,
    // then apply every other report filter. Avoid a full database scan.
    const seen = new Set<string>();
    for (const name of playerNames(q.playerNames)) {
      await scanStored(dbId, { ...q, playerNames: undefined, white: name,
        black: undefined, ignoreColors: true, exactPlayers: true }, (g) => {
        if (!seen.has(g.id) && matches(g, q)) { seen.add(g.id); visit(g); }
      }, requestId);
    }
    return;
  }
  const db = await open();
  const checkCancelled = () => {
    if (requestId !== undefined && cancelled.has(requestId))
      throw new Error("Search cancelled");
  };
  checkCancelled();
  const headerText = q.headerText?.trim().toLocaleLowerCase();
  const eitherPlayer = q.ignoreColors ? [q.white, q.black].find((value) => (value?.trim().length || 0) >= 3)?.trim().toLocaleLowerCase() : undefined;
  const indexedTerm = headerText && headerText.length >= 3 ? headerText : eitherPlayer;
  if (indexedTerm) {
    // Reuse existing substring indexes for either color; old databases need no migration.
    const index = db.transaction("games").objectStore("games").index("nameGrams");
    const fields = indexedTerm === headerText ? ["white", "black", "event"] : ["white", "black"];
    const keys = new Set((await Promise.all(fields.map(
      (field) => req(index.getAllKeys(`${dbId}|${field}|${indexedTerm.slice(0, 3)}`)),
    ))).flat());
    const found: { id: string; order: number }[] = [];
    const ids = [...keys];
    for (let i = 0; i < ids.length; i += 128) {
      checkCancelled();
      const store = db.transaction("games").objectStore("games");
      const batch: (GameRecord | undefined)[] = await Promise.all(
        ids.slice(i, i + 128).map((key) => req(store.get(key))),
      );
      for (const g of batch) if (g && matches(g, q)) found.push({ id: g.id, order: g.order });
    }
    checkCancelled();
    found.sort((a, b) => a.order - b.order);
    for (let i = 0; i < found.length; i += 128) {
      checkCancelled();
      const store = db.transaction("games").objectStore("games");
      const batch: (GameRecord | undefined)[] = await Promise.all(found.slice(i, i + 128).map((g) => req(store.get(g.id))));
      for (const g of batch) if (g && matches(g, q)) visit(g);
    }
    return;
  }
  const tx = db.transaction("games", "readonly");
  const selected = source(tx.objectStore("games"), dbId, q);
  await new Promise<void>((resolve, reject) => {
    const r = selected.source.openCursor(selected.range);
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const c = r.result;
      if (!c) {
        resolve();
        return;
      }
      try {
        checkCancelled();
        if (matches(c.value, q)) visit(c.value);
        c.continue();
      } catch (e) {
        reject(e);
      }
    };
  });
}

/** Probe native binary chunks, then verify exact FEN and current record revision.
 * Old browser databases remain usable until explicitly rebuilt. */
async function positionMatches(
  dbId: string,
  search: Search,
  visit: (game: GameRecord, hits?: IndexHit[]) => void,
  requestId?: number,
) {
  if (search.openingCodes) {
    const index = await openingClassifier.ready();
    return positionMatches(dbId, { ...search, openingCodes: undefined }, (game, hits) => {
      if (search.openingCodes!.includes(classifiedCode((name) => game.headers[name] || "", openingClassifier.game(game, index)))) visit(game, hits);
    }, requestId);
  }
  if (search.scout) { await scanScout(dbId, search, visit, requestId); return { legacy: 0 }; }
  const fen = search.position!;
  const exact = dbId + "|" + positionKey(fen);
  const key = await positionIndex.key(fen);
  const database = await open();
  // A common opening can hit every chunk. Read only their IDs upfront;
  // avoid retaining all blobs, key arrays and complete games in the JS heap.
  const chunkIds = await req(
    database
      .transaction("positionChunks")
      .objectStore("positionChunks")
      .index("keys")
      .getAllKeys(dbId + "|" + key),
  );
  for (const chunkId of chunkIds) {
    if (requestId !== undefined && cancelled.has(requestId)) throw new Error("Search cancelled");
    const chunk: PositionChunk | undefined = await req(
      database
        .transaction("positionChunks")
        .objectStore("positionChunks")
        .get(chunkId),
    );
    if (!chunk) continue;
    const matchesInChunk = await positionIndex.probe(chunk, fen);
    const candidates = [...new Set(matchesInChunk.map((h) => h.game))];
    if (!candidates.length) continue;
    const store = database.transaction("games").objectStore("games");
    const records: (GameRecord | undefined)[] = await Promise.all(
      candidates.map((id) => req(store.get(id))),
    );
    const current = new Map(
      records
        .filter(
          (g): g is GameRecord =>
            !!g &&
            g.positionChunk === chunk.id &&
            g.positions.includes(exact) &&
            matches(g, search),
        )
        .map((g) => [g.id, g]),
    );
    const hits = new Map<string, IndexHit[]>();
    for (const hit of matchesInChunk) {
      const game = current.get(hit.game);
      if (!game || game.revision !== hit.revision) continue;
      const list = hits.get(game.id) || [];
      list.push(hit);
      hits.set(game.id, list);
    }
    for (const [game, moves] of hits) visit(current.get(game)!, moves);
  }
  let legacy = 0;
  await new Promise<void>((resolve, reject) => {
    const cursor = database
      .transaction("games")
      .objectStore("games")
      .index("legacyPositions")
      .openCursor(exact);
    cursor.onerror = () => reject(cursor.error);
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return resolve();
      const game: GameRecord = c.value;
      if (!game.positionChunk && matches(game, search)) {
        visit(game);
        legacy++;
      }
      c.continue();
    };
  });
  return { legacy };
}

async function matchingPositionIds(library: string, search: Search, requestId?: number) {
  const matches: { id: string; order: number }[] = [];
  await positionMatches(library, search, (g) =>
    matches.push({ id: g.id, order: g.order }), requestId,
  );
  matches.sort((a, b) => a.order - b.order);
  return matches.map((g) => g.id);
}

async function discardUnused(tx: IDBTransaction, ids: Iterable<string>) {
  const store = tx.objectStore("games");
  for (const id of new Set(ids))
    if (!(await req(store.index("positionChunk").count(id))))
      tx.objectStore("positionChunks").delete(id);
}

async function maintainRows(args: MaintenanceChange) {
  const writes: GameRecord[] = [];
  for (const original of args.restore || []) {
    const restored = await record(args.db, original.pgn);
    writes.push({ ...restored, id: original.id, revision: original.revision + 2, order: original.order });
  }
  const appended = args.append !== undefined ? await record(args.db, args.append) : undefined;
  if (appended) writes.push(appended);
  const chunk = writes.length ? await positionIndex.build(args.db, writes.map((game) => ({ ...game, tree: preparedTrees.get(game) }))) : undefined;
  const storedChunk = chunk && await storeBinary(chunk);
  if (args.requestId !== undefined && cancelled.has(args.requestId)) throw new Error("Maintenance cancelled before saving this batch.");
  const database = await open(), tx = database.transaction(["games", "libraries", "positionChunks", "scoutIndexes", "trash"], "readwrite"), completion = done(tx);
  try {
    const store = tx.objectStore("games"), libs = tx.objectStore("libraries"), library = await req(libs.get(args.db));
    if (!library || library.storage === "native-v1") throw new Error(maintenanceConflict);
    checkDatabaseWrite(library, "maintenance", args);
    const oldChunks = new Set<string>();
    for (const original of args.remove || []) {
      const current: GameRecord | undefined = await req(store.get(original.id));
      if (!current || current.db !== args.db || current.revision !== original.revision) throw new Error(maintenanceConflict);
      if (current.positionChunk) oldChunks.add(current.positionChunk);
      store.delete(current.id); tx.objectStore("scoutIndexes").delete(`game:${current.id}`);
    }
    for (const original of args.restore || []) if (original.db !== args.db || await req(store.get(original.id))) throw new Error(maintenanceConflict);
    for (const key of args.consume || []) {
      const entry: TrashEntry | undefined = await req(tx.objectStore("trash").get(key));
      if (!entry || entry.db !== args.db) throw new Error("This Trash entry changed. Refresh Trash and try again.");
      tx.objectStore("trash").delete(key);
    }
    if (appended) appended.order = library.nextOrder || library.count;
    for (const game of writes) store.add({ ...game, positionChunk: chunk!.id, legacyPositions: undefined });
    if (storedChunk) tx.objectStore("positionChunks").add(storedChunk);
    for (const entry of args.trash || []) tx.objectStore("trash").add({ ...entry,
      ...(entry.kind === "merge" && appended ? { replacement: { id: appended.id, revision: appended.revision } } : {}) });
    libs.put({ ...library, count: library.count - (args.remove?.length || 0) + writes.length,
      nextOrder: (library.nextOrder || library.count) + Number(!!appended) });
    await discardUnused(tx, oldChunks);
    await completion;
  } catch (error) { try { tx.abort(); } catch { /* Already aborted. */ } await completion.catch(() => {}); throw error; }
  return appended;
}
async function maintain(args: MaintenanceChange) {
  const library = await bulk.library(args.db);
  if (!library) throw new Error("Database no longer exists");
  return library.storage === "native-v1" ? bulk.maintain(args) : maintainRows(args);
}
async function listTrash(dbId: string, offset = 0, limit = 25) {
  const database = await open(), tx = database.transaction("trash"), store = tx.objectStore("trash");
  const count = await req(store.index("db").count(dbId)), rows: ReturnType<typeof trashSummary>[] = [];
  let skipped = 0;
  await new Promise<void>((resolve, reject) => {
    const cursor = store.index("dbDeleted").openCursor(IDBKeyRange.bound([dbId, 0], [dbId, Number.MAX_SAFE_INTEGER]), "prev");
    cursor.onerror = () => reject(cursor.error);
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (!entry || rows.length >= Math.min(50, limit)) return resolve();
      if (skipped++ >= offset) rows.push(trashSummary(entry.value));
      entry.continue();
    };
  });
  return { rows, count };
}
async function changeTrash(id: number, op: "restoreTrash" | "purgeTrash", args: { db: string; ids: string[]; allowReferenceMaintenance?: boolean; keepReplacement?: boolean }) {
  const database = await open(); let changed = 0;
  for (const key of new Set(args.ids)) {
    if (cancelled.has(id)) break;
    const entry: TrashEntry | undefined = await req(database.transaction("trash").objectStore("trash").get(key));
    if (!entry || entry.db !== args.db) throw new Error("This Trash entry changed. Refresh Trash and try again.");
    let replacement: GameRecord | undefined;
    if (op === "restoreTrash" && entry.kind === "merge" && !args.keepReplacement) {
      if (!entry.replacement) throw new Error("The merge recovery record is incomplete.");
      replacement = await execute(id, "get", { db: args.db, id: entry.replacement.id }) as GameRecord | undefined;
      if (!replacement || replacement.revision !== entry.replacement.revision)
        throw new Error("The merged game has changed. Use Restore originals, keep merged game to preserve its newer edits.");
    }
    try {
      await maintain({ ...args, requestId: id, consume: [entry.id],
        ...(op === "purgeTrash" ? { purge: entry.games } : { restore: entry.games, remove: replacement ? [replacement] : [] }) });
    } catch (error) { if (cancelled.has(id)) break; throw error; }
    changed += entry.games.length;
    progress(id, `${op === "purgeTrash" ? "Permanently deleted" : "Restored"} ${changed.toLocaleString()} games`, changed);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return { changed, cancelled: cancelled.has(id) };
}
async function deleteGames(id: number, args: { db: string; ids: string[]; revisions?: Record<string, number>; allowReferenceMaintenance?: boolean }) {
  const ids = [...new Set(args.ids)]; let removed = 0;
  for (let offset = 0; offset < ids.length && !cancelled.has(id); offset += 25) {
    const games: GameRecord[] = [];
    for (const key of ids.slice(offset, offset + 25)) {
      const game = await execute(id, "get", { db: args.db, id: key }) as GameRecord | undefined;
      if (!game || game.db !== args.db) throw new Error(maintenanceConflict);
      if (args.revisions?.[key] !== undefined && args.revisions[key] !== game.revision) throw new Error(maintenanceConflict);
      games.push(game);
    }
    if (cancelled.has(id)) break;
    try {
      await maintain({ ...args, requestId: id, remove: games, trash: games.map((game) => trashEntry(args.db, [game])) });
    } catch (error) { if (cancelled.has(id)) break; throw new Error(`${removed} games moved to Trash before stopping. ${error instanceof Error ? error.message : String(error)}`); }
    removed += games.length;
    progress(id, `Moved ${removed.toLocaleString()} games to Trash`, removed, ids.length);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return removed;
}

async function scanDuplicates(id: number, args: { db: string; search?: Search }): Promise<DuplicateScan> {
  const buckets = new Map<string, { id: string; revision: number }[]>();
  const visit = (game: Pick<GameRecord, "id" | "revision" | "headers" | "plies">) => {
    const key = duplicateBucket(game), list = buckets.get(key) || [];
    list.push({ id: game.id, revision: game.revision }); buckets.set(key, list);
  };
  const database = await open(), library = await bulk.library(args.db);
  if (!library) throw new Error("Database no longer exists");
  let scanned = 0;
  try {
   if (library.storage === "native-v1") scanned = await bulk.duplicateMetadata(id, args.db, args.search || {}, visit);
   else {
    const selected = args.search?.position || args.search?.scout
      ? new Set(await execute(id, "ids", { db: args.db, search: args.search }) as string[]) : undefined;
    let after = -1;
    while (!cancelled.has(id)) {
      const batch: GameRecord[] = await req(database.transaction("games").objectStore("games").index("order")
        .getAll(IDBKeyRange.bound([args.db, after], [args.db, Number.MAX_SAFE_INTEGER], true), 256));
      if (!batch.length) break;
      after = batch.at(-1)!.order;
      for (const game of batch) if ((!selected || selected.has(game.id)) && matches(game, args.search || {})) { visit(game); scanned++; }
      progress(id, `Checking duplicate candidates: ${scanned.toLocaleString()} games`, scanned);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
   }
  } catch (error) { if (cancelled.has(id)) return { groups: [], scanned, cancelled: true, moreGroups: 0 }; throw error; }
  const groups: DuplicateGroup[] = []; let moreGroups = 0, verified = 0;
  for (const bucket of buckets.values()) {
    if (cancelled.has(id)) break;
    if (bucket.length < 2) continue;
    const matches = new Map<string, { members: DuplicateMember[]; copies: number; moves: number; canonical: string; exact: boolean }>();
    let retainedBytes = 0;
    for (const ref of bucket) {
      if (cancelled.has(id)) break;
      const game = await execute(id, "get", { db: args.db, id: ref.id }) as GameRecord | undefined;
      if (!game || game.db !== args.db || game.revision !== ref.revision) throw new Error(maintenanceConflict);
      const tree = parseGame(game.pgn), canonical = canonicalDuplicate(tree), identity = duplicateIdentity(tree);
      // Full strings establish grouping, including the entire canonical PGN
      // when dates/players are unknown. No digest or opening-prefix equality.
      const key = identity === undefined ? "exact:" + canonical : "game:" + identity;
      if (!matches.has(key)) retainedBytes += 2 * (key.length + canonical.length);
      if (retainedBytes > 32 * 1024 * 1024) throw new Error("These candidate annotations are too large for one scan. Narrow the filters and scan the filtered games.");
      const group = matches.get(key) || { members: [], copies: 0, moves: game.plies, canonical, exact: true };
      group.copies++; group.exact &&= canonical === group.canonical;
      if (group.members.length < 50) group.members.push({ id: game.id, revision: game.revision,
        title: `${game.headers.White} — ${game.headers.Black}, ${game.headers.Date}` });
      matches.set(key, group); verified++;
      if (verified % 25 === 0) progress(id, `Verified ${verified.toLocaleString()} candidate games`, verified);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (cancelled.has(id)) break; // Incomplete buckets must not masquerade as complete groups.
    for (const group of matches.values()) if (group.copies > 1) {
      if (groups.length < 100) groups.push({ members: group.members, copies: group.copies, moves: group.moves, exact: group.exact });
      else moreGroups++;
    }
  }
  return { groups, scanned, cancelled: cancelled.has(id), moreGroups };
}
async function duplicateGames(id: number, args: { db: string; members: DuplicateMember[] }) {
  if (!Array.isArray(args.members) || args.members.length < 2 || args.members.length > 50) throw new Error("Review between 2 and 50 games per merge.");
  const games: GameRecord[] = [];
  for (const member of args.members) {
    if (cancelled.has(id)) throw new Error("Duplicate review cancelled");
    const game = await execute(id, "get", { db: args.db, id: member.id }) as GameRecord | undefined;
    if (!game || game.db !== args.db || game.revision !== member.revision) throw new Error(maintenanceConflict);
    games.push(game);
  }
  return games;
}

async function rebuildIndex(id: number, libraryId: string) {
  const database = await open();
  let after = -1,
    indexed = 0;
  const library: Library = await req(
    database.transaction("libraries").objectStore("libraries").get(libraryId),
  );
  while (!cancelled.has(id)) {
    const games: GameRecord[] = await req(
      database
        .transaction("games")
        .objectStore("games")
        .index("order")
        .getAll(
          IDBKeyRange.bound(
            [libraryId, after],
            [libraryId, Number.MAX_SAFE_INTEGER],
            true,
          ),
          25,
        ),
    );
    if (!games.length) break;
    after = games.at(-1)!.order;
    const chunk = await positionIndex.build(libraryId, games);
    const storedChunk = await storeBinary(chunk);
    if (cancelled.has(id)) break;
    const tx = database.transaction(["games", "positionChunks"], "readwrite");
    const completion = done(tx);
    const store = tx.objectStore("games");
    const old = new Set<string>();
    let used = false;
    for (const game of games) {
      const current: GameRecord | undefined = await req(store.get(game.id));
      // Another tab can edit or delete during WASM work. Never write that snapshot back.
      if (!current || current.revision !== game.revision) continue;
      if (current.positionChunk) old.add(current.positionChunk);
      store.put({
        ...current,
        positionChunk: chunk.id,
        legacyPositions: undefined,
      });
      used = true;
      indexed++;
    }
    if (used) tx.objectStore("positionChunks").put(storedChunk);
    await discardUnused(tx, old);
    await completion;
    progress(
      id,
      `Indexed ${indexed.toLocaleString()} games`,
      indexed,
      library.count,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return { indexed, cancelled: cancelled.has(id) };
}
function summary(g: GameRecord) {
  const { pgn, positions, fingerprint, nameGrams, legacyPositions, ...brief } =
    g;
  return brief;
}
/** Browsing a database must not deserialize every PGN to show fifty headers. */
async function unfilteredPage(
  db: IDBDatabase,
  library: string,
  offset: number,
  limit: number,
) {
  const tx = db.transaction(["games", "libraries"]);
  const metadata: Library | undefined = await req(
    tx.objectStore("libraries").get(library),
  );
  if (!metadata || offset >= metadata.count)
    return { rows: [], count: metadata?.count || 0 };
  const index = tx.objectStore("games").index("order");
  const contiguous = metadata.nextOrder === metadata.count;
  const range = IDBKeyRange.bound(
    [library, contiguous ? offset : 0],
    [library, Number.MAX_SAFE_INTEGER],
  );
  const rows: ReturnType<typeof summary>[] = [];
  await new Promise<void>((resolve, reject) => {
    const cursor = index.openCursor(range);
    let skipped = contiguous;
    cursor.onerror = () => reject(cursor.error);
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c || rows.length >= limit) return resolve();
      if (!skipped && offset > 0) {
        skipped = true;
        c.advance(offset);
        return;
      }
      rows.push(summary(c.value));
      if (rows.length >= limit) resolve();
      else c.continue();
    };
  });
  return { rows, count: metadata.count };
}
const bulk = new BulkDatabase(open, (id) => cancelled.has(id), progress);
async function editHeaders(id: number, args: HeaderEditRequest): Promise<HeaderEditResult> {
  const change = validateHeaderChange(args.change), database = await open();
  const wanted = args.ids ? new Set(args.ids) : null, selected: { id: string; revision: number }[] = [];
  let updated = 0;
  try {
    await scan(args.db, args.search || {}, (game) => {
      if (cancelled.has(id)) throw new Error("Edit cancelled");
      if (!wanted || wanted.has(game.id)) selected.push({ id: game.id, revision: game.revision });
    });
    for (let offset = 0; offset < selected.length; offset += 100) {
      if (cancelled.has(id)) break;
      const batch = selected.slice(offset, offset + 100), store = database.transaction("games").objectStore("games");
      const old: (GameRecord | undefined)[] = await Promise.all(batch.map((g) => req(store.get(g.id))));
      const changed: { old: GameRecord; next: GameRecord; tree?: GameTree }[] = [];
      for (const [index, game] of old.entries()) {
        if (cancelled.has(id)) break;
        if (!game || game.db !== args.db || game.revision !== batch[index].revision)
          throw new Error("A game changed in another tab. Reopen and retry.");
        const pgn = changePgnHeader(game.pgn, change);
        if (pgn === game.pgn) continue;
        const next = await record(args.db, pgn);
        changed.push({ old: game, next: { ...next, id: game.id, order: game.order, revision: game.revision + 1 }, tree: preparedTrees.get(next) });
      }
      if (cancelled.has(id)) break;
      if (!changed.length) continue;
      const chunk = await positionIndex.build(args.db, changed.map((g) => ({ ...g.next, tree: g.tree })));
      const storedChunk = await storeBinary(chunk);
      if (cancelled.has(id)) break;
      const tx = database.transaction(["games", "positionChunks"], "readwrite"), completion = done(tx), games = tx.objectStore("games");
      const current: (GameRecord | undefined)[] = await Promise.all(changed.map((g) => req(games.get(g.old.id))));
      if (current.some((g, index) => !g || g.revision !== changed[index].old.revision || g.db !== args.db)) {
        tx.abort();
        await completion.catch(() => {});
        throw new Error("A game changed in another tab. Reopen and retry.");
      }
      for (const g of changed) games.put({ ...g.next, positionChunk: chunk.id });
      tx.objectStore("positionChunks").put(storedChunk);
      await discardUnused(tx, new Set(changed.map((g) => g.old.positionChunk).filter((key): key is string => !!key)));
      await completion;
      updated += changed.length;
      progress(id, `Updated ${updated.toLocaleString()} game headers`, updated, selected.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } catch (error) {
    if (!cancelled.has(id)) throw new Error(`${updated.toLocaleString()} game headers updated before stopping. ${error instanceof Error ? error.message : String(error)}`);
  }
  return { updated, matched: selected.length, cancelled: cancelled.has(id) };
}
async function execute(id: number, op: string, args: any): Promise<unknown> {
  const db = await open();
  if (op === "importLumbras") {
    const release = args.release as LumbrasRelease;
    const file = args.file as File;
    if (!validLumbrasRelease(release) || !(file instanceof File) || !file.size ||
        ![ `LumbrasGigabase_OTB_${release.year}.pgn`, `LumbrasGigabase_OTB_${release.year}_partial_release.pgn` ].includes(file.name))
      throw new Error("Invalid Lumbra OTB release.");
    const libraryId = `lumbras-otb-${release.year}`;
    let library = await bulk.library(libraryId);
    if (library && library.lumbras?.year !== release.year) throw new Error("The Lumbra database identifier is already in use.");
    if (library?.lumbras?.sha256 === release.sha256) return { library, cancelled: false, rejectedCount: 0 };
    if (!library) {
      const tx = db.transaction("libraries", "readwrite"), completion = done(tx);
      tx.objectStore("libraries").add({ id: libraryId, name: `Lumbra OTB ${release.year}`, created: Date.now(),
        count: 0, nextOrder: 0, readOnly: true, lumbras: { year: release.year } } satisfies Library);
      await completion;
    }
    const result = await bulk.import(id, { db: libraryId, files: [file], skipDuplicates: true });
    if (result.cancelled) return { ...result, library: await bulk.library(libraryId) };
    if (!result.imported && !result.skipped) throw new Error("No games could be imported from this Lumbra release.");
    const tx = db.transaction("libraries", "readwrite"), completion = done(tx), store = tx.objectStore("libraries");
    const current: Library = await req(store.get(libraryId));
    const completed = { ...current, lumbras: release };
    store.put(completed);
    await completion;
    return { ...result, library: completed };
  }
  if (op === "importTwic") {
    const manifest = validateTwicManifest(args.manifest as TwicManifest);
    // This operation has no arbitrary destination: it can only populate/resume
    // its own issue database. Ordinary imports cannot append to a reference.
    const libraryId = `twic-${manifest.issue}`;
    let library: Library | undefined = await req(db.transaction("libraries").objectStore("libraries").get(libraryId));
    if (library && (library.twic?.issue !== manifest.issue || library.twic.sha256 !== manifest.sha256))
      throw new Error("This TWIC issue differs from the saved source. The existing database was kept.");
    if (library?.twic?.complete) return { library, imported: 0, cancelled: false };
    const file = args.file as File;
    if (!(file instanceof Blob) || file.size !== manifest.bytes) throw new Error("Incomplete TWIC download.");
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))].map(v => v.toString(16).padStart(2, "0")).join("");
    if (hash !== manifest.sha256) throw new Error("TWIC download checksum failed. Try downloading again.");
    if (cancelled.has(id)) return { library, imported: 0, cancelled: true };
    if (!library) {
      library = { id: libraryId, name: `TWIC ${manifest.issue} (partial)`, created: Date.now(), count: 0, nextOrder: 0, readOnly: true,
        twic: { issue: manifest.issue, sha256: manifest.sha256, published: manifest.published, complete: false, rejected: 0 } };
      const tx = db.transaction("libraries", "readwrite");
      const completion = done(tx);
      tx.objectStore("libraries").add(library); // Cross-tab races cannot overwrite an existing issue.
      await completion;
    }
    const result = await bulk.import(id, { db: libraryId, files: [file], skipDuplicates: true });
    if (!result.cancelled) {
      if (!(await bulk.library(libraryId))?.count) throw new Error("No games could be imported from this TWIC download. Please retry.");
      const tx = db.transaction("libraries", "readwrite"), completion = done(tx), store = tx.objectStore("libraries");
      const current: Library = await req(store.get(libraryId));
      library = { ...current, name: current.name === `TWIC ${manifest.issue} (partial)` ? `TWIC ${manifest.issue}` : current.name,
        twic: { ...current.twic!, complete: true, rejected: result.rejectedCount } };
      store.put(library); await completion;
    } else library = await bulk.library(libraryId);
    return { ...result, library };
  }
  if (op === "scoutMatch") return scout.match(args.pgn, args.query);
  if (op === "reindex") await scout.clear(args.db);
  if (op === "printGames") {
    let ids: string[];
    if (args.ids) ids = [...new Set<string>(args.ids)];
    else {
      const found = await execute(id, "query", { db: args.db, search: args.search || {}, sort: args.sort, offset: 0, limit: 101 }) as { rows: GameRecord[]; count: number };
      if (found.count > 100) throw new Error("Print up to 100 games at a time. Narrow the filter or select fewer games.");
      ids = found.rows.map((row) => row.id);
    }
    if (!ids.length) throw new Error("No games to print in this selection.");
    if (ids.length > 100) throw new Error("Print up to 100 games at a time. Select fewer games.");
    const games: GameRecord[] = []; let bytes = 0;
    for (const key of ids) {
      if (cancelled.has(id)) throw new Error("Print preparation cancelled");
      const game = await execute(id, "get", { id: key, db: args.db }) as GameRecord | undefined;
      if (!game || game.db !== args.db) throw new Error("A selected game is no longer in this database. Refresh the list and try again.");
      bytes += game.pgn.length;
      if (bytes > 8 * 1024 * 1024) throw new Error("These annotations are too large for one print preview. Select fewer games.");
      games.push(game);
      progress(id, `Preparing game ${games.length} of ${ids.length}`, games.length, ids.length);
    }
    const field = args.sort && gameColumns.find((c) => c.key === args.sort.column)?.header;
    if (args.sort && !field) throw new Error("Unknown sort column");
    games.sort((a, b) => (field ? compareGameValues(gameSortValue(args.sort.column, a.headers[field]), gameSortValue(args.sort.column, b.headers[field]), args.sort) : 0) || a.order - b.order);
    let nodes = 0;
    const prepared = [];
    for (const game of games) {
      if (cancelled.has(id)) throw new Error("Print preparation cancelled");
      const tree = parseGame(game.pgn); nodes += tree.nodes.length;
      if (nodes > 15000) throw new Error("This analysis has too many moves for one print preview. Select fewer games.");
      prepared.push({ tree, number: game.order + 1 });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return prepared;
  }
  const libraryId = args.db || (args.id ? nativeLibrary(args.id) : undefined);
  const library = libraryId ? await bulk.library(libraryId) : undefined;
  checkDatabaseWrite(library, op, args);
  if (op === "trash") return listTrash(args.db, args.offset, args.limit);
  if (op === "restoreTrash" || op === "purgeTrash") return changeTrash(id, op, args);
  if (op === "deleteGames") return deleteGames(id, args);
  if (op === "duplicateCandidates") return scanDuplicates(id, args);
  if (op === "previewDuplicateMerge" || op === "mergeDuplicates") {
    const games = await duplicateGames(id, args), preview = previewDuplicateMerge(games, args.baseId, args.headers);
    if (op === "previewDuplicateMerge") return preview;
    const game = await maintain({ db: args.db, requestId: id, append: preview.pgn, remove: games,
      trash: [trashEntry(args.db, games, "merge")], allowReferenceMaintenance: args.allowReferenceMaintenance });
    return { game, originals: games.length };
  }
  // Existing databases keep their original storage. A first large import uses
  // the native path; subsequent writes always follow that database's format.
  const largeImport =
    op === "import" &&
    library?.count === 0 &&
    !(await req(db.transaction("trash").objectStore("trash").index("db").count(args.db))) &&
    (args.bulk ||
      (args.files || []).reduce((n: number, f: File) => n + f.size, 0) +
        (args.text?.length || 0) >
        5 * 1024 * 1024);
  if (library?.storage === "native-v1" || largeImport) {
    switch (op) {
      case "import":
        return bulk.import(id, args);
      case "query":
        return bulk.query(args, id);
      case "get":
        return bulk.get(args.id);
      case "ids":
        return bulk.ids(args);
      case "navigate":
        return bulk.navigate(args);
      case "tree":
        return bulk.tree(args, id);
      case "stats":
        return bulk.stats(args);
      case "players":
        return bulk.players(args, id);
      case "preparation":
        return bulk.preparation(args, id);
      case "save":
        return bulk.save(args);
      case "export":
        return bulk.export(args);
      case "reindex":
        return bulk.reindex(id, args.db);
      case "editHeaders":
        return bulk.editHeaders(id, args);
      case "duplicates":
        return bulk.duplicates(args.db);
    }
  }
  switch (op) {
    case "libraries":
      return req(db.transaction("libraries").objectStore("libraries").getAll());
    case "create":
      return create(args.name, args.readOnly === true, args.study === true);
    case "deleteDatabase":
      return deleteDatabase(args.db);
    case "import":
      return importPgn(id, args);
    case "reindex":
      return rebuildIndex(id, args.db);
    case "editHeaders":
      return editHeaders(id, args);
    case "query": {
      const offset = Math.max(0, args.offset || 0), limit = args.limit || 50;
      if (args.sort) {
        const sort: GameSort = args.sort;
        const field = gameColumns.find((c) => c.key === sort.column)?.header;
        if (!field) throw new Error("Unknown sort column");
        const rows: { row: ReturnType<typeof summary>; value: ReturnType<typeof gameSortValue> }[] = [];
        const visit = (g: GameRecord) => {
          if (cancelled.has(id)) throw new Error("Search cancelled");
          rows.push({ row: summary(g), value: gameSortValue(sort.column, g.headers[field]) });
        };
        if (args.search?.position) await positionMatches(args.db, args.search, visit, id);
        else await scanStored(args.db, args.search || {}, visit, id);
        rows.sort((a, b) => compareGameValues(a.value, b.value, sort) || a.row.order - b.row.order);
        const offset = Math.max(0, args.offset || 0);
        return { count: rows.length, rows: rows.slice(offset, offset + (args.limit || 50)).map((r) => r.row) };
      }
      if (!hasSearchFilters(args.search || {}))
        return unfilteredPage(db, args.db, args.offset || 0, args.limit || 50);
      if (args.search?.position) {
        const ids = await matchingPositionIds(args.db, args.search, id);
        const store = db.transaction("games").objectStore("games");
        const games: (GameRecord | undefined)[] = await Promise.all(
          ids
            .slice(offset, offset + limit)
            .map((id) => req(store.get(id))),
        );
        return {
          count: ids.length,
          rows: games.filter((g): g is GameRecord => !!g).map(summary),
        };
      }
      const rows: unknown[] = [];
      let count = 0;
      await scanStored(args.db, args.search || {}, (g) => {
        if (count >= offset && rows.length < limit)
          rows.push(summary(g));
        count++;
      }, id);
      return { rows, count };
    }
    case "get":
      return req(db.transaction("games").objectStore("games").get(args.id));
    case "navigate": {
      const result = await execute(id, "query", { ...args, offset: 0, limit: Number.MAX_SAFE_INTEGER }) as { rows: GameRecord[]; count: number };
      const at = result.rows.findIndex((r) => r.id === args.current);
      const index = navigationIndex(result.count, at, args.direction, args.index);
      return { id: result.rows[index]?.id || null, index, count: result.count };
    }
    case "ids": {
      if (args.search?.position)
        return matchingPositionIds(args.db, args.search, id);
      const ids: string[] = [];
      await scan(args.db, args.search || {}, (g) => ids.push(g.id), id);
      return ids;
    }
    case "save": {
      const next = await record(args.db, args.pgn);
      if (!args.id) {
        await writeBatch(args.db, [next], false);
        return next;
      }
      // The new revision and index become visible together, in one transaction.
      const chunk = await positionIndex.build(args.db, [
        {
          ...next,
          id: args.id,
          revision: args.revision + 1,
          tree: preparedTrees.get(next),
        },
      ]);
      const storedChunk = await storeBinary(chunk);
      const tx = db.transaction(["games", "positionChunks"], "readwrite");
      const completion = done(tx);
      const store = tx.objectStore("games");
      const old: GameRecord = await req(store.get(args.id));
      if (!old || old.db !== args.db || old.revision !== args.revision) {
        tx.abort();
        await completion.catch(() => {});
        throw new Error(
          "This game changed in another tab. Save a new copy or reopen it before replacing.",
        );
      }
      const saved = {
        ...next,
        id: old.id,
        order: old.order,
        revision: old.revision + 1,
        positionChunk: chunk.id,
      };
      store.put(saved);
      tx.objectStore("positionChunks").put(storedChunk);
      if (old.positionChunk) await discardUnused(tx, [old.positionChunk]);
      await completion;
      return saved;
    }
    case "export": {
      const parts: string[] = [], entries: { pgn: string; order: number; value: ReturnType<typeof gameSortValue> }[] = [];
      const ids = args.ids ? new Set(args.ids) : null;
      const field = args.sort && gameColumns.find((c) => c.key === args.sort.column)?.header;
      if (args.sort && !field) throw new Error("Unknown sort column");
      await scan(args.db, args.search || {}, (g) => {
        if (ids && !ids.has(g.id)) return;
        const pgn = g.pgn.trim() + "\n\n";
        if (field) entries.push({ pgn, order: g.order, value: gameSortValue(args.sort.column, g.headers[field]) });
        else parts.push(pgn);
      });
      if (field) {
        entries.sort((a, b) => compareGameValues(a.value, b.value, args.sort) || a.order - b.order);
        for (const entry of entries) parts.push(entry.pgn);
      }
      return new Blob(parts, { type: "application/x-chess-pgn" });
    }
    case "tree": {
      const moves = new Map<
        string,
        {
          san: string;
          uci: string;
          games: number;
          white: number;
          draws: number;
          black: number;
          details?: ReferenceDetails;
        }
      >();
      let total = 0;
      const decoded = new Map<
        number,
        NonNullable<ReturnType<typeof indexedMove>>
      >();
      const found = await positionMatches(
        args.db,
        {
          ...args.search,
          position: args.fen,
        },
        (g, native) => {
          if (cancelled.has(id)) throw new Error("Search cancelled");
          total++;
          if (native) {
            const seen = new Set<number>();
            for (const hit of native) {
              if (!hit.mainline || !hit.move || seen.has(hit.move)) continue;
              seen.add(hit.move);
              let move = decoded.get(hit.move);
              if (!move) {
                move = indexedMove(args.fen, hit.move)!;
                decoded.set(hit.move, move);
              }
              const m = moves.get(move.uci) || {
                ...move,
                games: 0,
                white: 0,
                draws: 0,
                black: 0,
              };
              m.games++;
              if (args.details) addReferenceDetails(m.details ||= emptyReferenceDetails(), g.headers[args.fen.split(" ")[1] === "w" ? "WhiteElo" : "BlackElo"] || "", g.date);
              if (g.result === "1-0") m.white++;
              else if (g.result === "0-1") m.black++;
              else if (g.result === "1/2-1/2") m.draws++;
              moves.set(move.uci, m);
            }
            return;
          }
          const tree = parseGame(g.pgn);
          const seen = new Set<string>();
          for (const n of [tree.nodes[0], ...mainline(tree)]) {
            if (positionKey(n.fen) !== positionKey(args.fen)) continue;
            // Statistics count actual mainline games; alternatives remain searchable.
            const child = tree.nodes[n.children[0]];
            if (!child || seen.has(child.uci)) continue;
            seen.add(child.uci);
            const m = moves.get(child.uci) || {
              san: child.san,
              uci: child.uci,
              games: 0,
              white: 0,
              draws: 0,
              black: 0,
            };
            m.games++;
            if (args.details) addReferenceDetails(m.details ||= emptyReferenceDetails(), g.headers[args.fen.split(" ")[1] === "w" ? "WhiteElo" : "BlackElo"] || "", g.date);
            if (g.result === "1-0") m.white++;
            else if (g.result === "0-1") m.black++;
            else if (g.result === "1/2-1/2") m.draws++;
            moves.set(child.uci, m);
          }
        },
      );
      return {
        total,
        index: found.legacy ? "chess_db + legacy index" : "chess_db WASM",
        legacy: found.legacy,
        moves: [...moves.values()].sort((a, b) => b.games - a.games),
      };
    }
    case "players": {
      const lookup = new PlayerLookup(args.text);
      if (lookup.text.length >= 2)
        await scanStored(args.db, lookup.search, (g) => lookup.add(g.headers.White || "", g.headers.Black || ""), id);
      return lookup.result();
    }
    case "stats": {
      const stats = new Statistics();
      await scan(args.db, args.search || {}, (g) => stats.add((name) => g.headers[name] || "", g.id));
      return stats.result();
    }
    case "preparation": {
      const report = new Preparation(args);
      const openings = await openingClassifier.ready();
      let count = 0;
      await scan(args.db, args.search || {}, (g) => {
        report.add((name) => g.headers[name] || "", g.id, openingClassifier.game(g, openings));
        if (++count % 25 === 0) progress(id, `Recognizing openings · ${count.toLocaleString()} games`);
      }, id);
      return report.result();
    }
    case "duplicates": {
      const groups = new Map<string, { id: string; title: string }[]>();
      await scan(args.db, {}, (g) => {
        const a = groups.get(g.fingerprint) || [];
        a.push({
          id: g.id,
          title: `${g.headers.White} — ${g.headers.Black}, ${g.date}`,
        });
        groups.set(g.fingerprint, a);
      });
      return [...groups.values()].filter((a) => a.length > 1);
    }
    case "rename": {
      const tx = db.transaction("libraries", "readwrite");
      const completion = done(tx);
      const s = tx.objectStore("libraries");
      const lib = await req(s.get(args.db));
      s.put({ ...lib, name: args.name });
      await completion;
      return true;
    }
    default:
      throw new Error(`Unknown operation: ${op}`);
  }
}
let mutations = Promise.resolve();
ctx.onmessage = (e) => {
  const { id, op, args } = e.data;
  if (op === "cancel") {
    if (requests.has(args.id)) cancelled.add(args.id);
    return;
  }
  requests.add(id);
  const run = async () => {
    try {
      let result;
      for (let attempt = 0; ; attempt++) {
        try {
          result = await execute(id, op, args);
          break;
        } catch (e) {
          if (
            attempt >= 2 ||
            !(e instanceof Error) ||
            e.message !== "Native database snapshot changed" ||
            ![
              "query",
              "navigate",
              "get",
              "ids",
              "tree",
              "stats",
              "players",
              "preparation",
              "export",
              "duplicates",
            ].includes(op)
          )
            throw e;
          bulk.refresh(args.db || nativeLibrary(args.id));
        }
      }
      ctx.postMessage({ id, result });
    } catch (e) {
      ctx.postMessage({
        id,
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      cancelled.delete(id);
      requests.delete(id);
    }
  };
  if (
    ["import", "importTwic", "importLumbras", "create", "save", "deleteGames", "deleteDatabase", "rename", "reindex", "editHeaders", "restoreTrash", "purgeTrash", "mergeDuplicates"].includes(
      op,
    )
  )
    mutations = mutations.then(run, run);
  else void run();
};
