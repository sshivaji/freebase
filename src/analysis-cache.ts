import { type EngineLine, type EngineMode, pvSan } from "./engine";

// Bump when any bundled engine, network, search adapter or score conversion changes.
const REVISION = "engines-2026-10-13-v1";
const LIMIT = 2000;
export interface CachedAnalysis { key: string; savedAt: number; lines: EngineLine[] }
export interface AnalysisSettings { depth: number; lines: number; hash: number; parameters?: Record<string, string> }
export function analysisKey(mode: EngineMode, position: string, settings: AnalysisSettings): string {
  // Full root + move history matters for repetition and the fifty-move rule.
  // A board-only hash would incorrectly reuse analysis across those histories.
  return JSON.stringify([REVISION, mode, position, settings.depth, settings.lines, settings.hash, Object.entries(settings.parameters || {}).sort(([a], [b]) => a.localeCompare(b))]);
}
let connection: Promise<IDBDatabase> | undefined;
function open() {
  return connection ||= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("freebase-analysis", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("positions", { keyPath: "key" }).createIndex("savedAt", "savedAt");
    request.onerror = () => { connection = undefined; reject(request.error || new Error("Analysis storage unavailable")); };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
  });
}
function validLines(lines: EngineLine[], fen: string) {
  return Array.isArray(lines) && lines.length > 0 && lines.length <= 10 && lines.every((line) =>
    Number.isInteger(line.depth) && line.depth >= 0 && line.depth <= 256 &&
    Number.isInteger(line.multipv) && line.multipv > 0 && line.multipv <= 10 &&
    (line.score?.type === "cp" || line.score?.type === "mate") && Number.isFinite(line.score.value) &&
    (!line.wdl || (line.wdl.length === 3 && line.wdl.every((n) => Number.isInteger(n) && n >= 0 && n <= 1000) && line.wdl.reduce((a, b) => a + b, 0) === 1000)) &&
    Array.isArray(line.pv) && line.pv.length <= 512 && line.pv.every((move) => typeof move === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) &&
    pvSan(fen, line.pv).length === line.pv.length,
  );
}
export async function cachedAnalysis(key: string, fen: string): Promise<CachedAnalysis | null> {
  const db = await open();
  const value = await new Promise<CachedAnalysis | undefined>((resolve, reject) => {
    const request = db.transaction("positions").objectStore("positions").get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (!value || value.key !== key || !Number.isFinite(value.savedAt)) return null;
  try { return validLines(value.lines, fen) ? value : null; } catch { return null; }
}
export async function saveAnalysis(key: string, fen: string, lines: EngineLine[]) {
  if (key.length > 65536 || !validLines(lines, fen)) return;
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("positions", "readwrite"), store = tx.objectStore("positions");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error("Unable to save analysis"));
    store.put({ key, savedAt: Date.now(), lines });
    const count = store.count();
    count.onsuccess = () => {
      let remove = count.result - LIMIT;
      if (remove <= 0) return;
      const cursor = store.index("savedAt").openCursor();
      cursor.onsuccess = () => {
        const current = cursor.result;
        if (!current || remove-- <= 0) return;
        current.delete(); current.continue();
      };
    };
  });
}
export async function clearAnalysisCache() {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("positions", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error("Unable to clear analysis"));
    tx.objectStore("positions").clear();
  });
}
