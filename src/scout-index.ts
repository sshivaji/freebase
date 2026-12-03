import { BulkIndex } from "./bulk-index";
import { CHESSDB_BUILD } from "./chessdb";
import { Scoutfish, SCOUT_BUILD, scoutOffsets } from "./scoutfish";
import { readBinary, storeBinary } from "./storage-binary";
const version = `${SCOUT_BUILD}/${CHESSDB_BUILD}`;
const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(readBinary(r.result)); r.onerror = () => reject(r.error); });
interface CachedIndex { id: string; db: string; revision: number; version: string; index: Blob }
export class ScoutIndex {
  private builder = new BulkIndex();
  private engine = new Scoutfish();
  private building = new Map<string, Promise<Blob>>();
  constructor(private open: () => Promise<IDBDatabase>) {}
  async index(id: string, db: string, revision: number, source: () => Promise<Uint8Array>, onBuild?: () => void): Promise<Blob> {
    const key = `${id}:${revision}`;
    const pending = this.building.get(key); if (pending) return pending;
    const build = (async () => {
      const database = await this.open();
      const cached = await req<CachedIndex | undefined>(database.transaction("scoutIndexes").objectStore("scoutIndexes").get(id));
      if (cached?.version === version && cached.revision === revision) return cached.index;
      onBuild?.();
      const result = await this.builder.scout(await source());
      const stored = await storeBinary({ id, db, revision, version, index: result.index });
      // Cache only, never alter game records. Check the library still exists
      // in this transaction so a concurrent database deletion cannot leave files.
      await new Promise<void>((resolve, reject) => {
        const tx = database.transaction(["scoutIndexes", "libraries"], "readwrite");
        const exists = tx.objectStore("libraries").get(db);
        exists.onsuccess = () => { if (exists.result) tx.objectStore("scoutIndexes").put(stored); };
        tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); tx.onerror = () => reject(tx.error);
      });
      return result.index;
    })();
    this.building.set(key, build);
    try { return await build; } finally { this.building.delete(key); }
  }
  async search(index: Blob, query: string, offsets: number[]) {
    const available = new Set(await scoutOffsets(index));
    if (offsets.some((offset) => !available.has(offset))) throw new Error("A selected game could not be indexed by Scoutfish. Repair or reimport it before searching; no partial results were used.");
    return this.engine.search(index, query, offsets);
  }
  async clear(db: string) {
    const database = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction("scoutIndexes", "readwrite"), store = tx.objectStore("scoutIndexes");
      const cursor = store.index("db").openKeyCursor(db);
      cursor.onsuccess = () => { const row = cursor.result; if (row) { store.delete(row.primaryKey); row.continue(); } };
      tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error);
    });
  }
  async match(pgn: string, query: string) {
    const built = await this.builder.scout(new TextEncoder().encode(pgn));
    if (built.rejected) throw new Error("Cannot replay this game for pattern search.");
    // A single parsed game's first tag can follow whitespace/BOM. Read its
    // native byte offset rather than assuming zero.
    if (!built.games) return [];
    const offset = (await scoutOffsets(built.index))[0];
    return (await this.search(built.index, query, [offset]))[0]?.plies || [];
  }
}
