import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { parseGame, START } from "./model";
import { uciPosition } from "./engine";
beforeEach(() => { vi.resetModules(); vi.stubGlobal("indexedDB", new IDBFactory()); });
afterEach(() => vi.unstubAllGlobals());
const line = { depth: 6, multipv: 1, score: { type: "cp" as const, value: 21 }, pv: ["e2e4", "e7e5"], nodes: 100, nps: 200 };
const settings = { depth: 6, lines: 1, hash: 32 };

test("analysis identity separates move history, engine and search settings", async () => {
  const { analysisKey } = await import("./analysis-cache");
  const a = parseGame("1.Nf3 Nf6 2.Ng1 Ng8 *"), b = parseGame("1.Nc3 Nc6 2.Nb1 Nb8 *");
  expect(a.nodes.at(-1)!.fen).toBe(b.nodes.at(-1)!.fen);
  const position = uciPosition(a, a.nodes.length - 1);
  const key = analysisKey("lite", position, settings);
  expect(key).not.toBe(analysisKey("lite", uciPosition(b, b.nodes.length - 1), settings));
  expect(key).not.toBe(analysisKey("full", position, settings));
  expect(key).not.toBe(analysisKey("lite", position, { ...settings, lines: 3 }));
  expect(key).not.toBe(analysisKey("lite", position, { ...settings, depth: 8 }));
});

test("stored analysis is legal in its position, bounded, clearable and preserves signed mate zero", async () => {
  const { cachedAnalysis, saveAnalysis, clearAnalysisCache } = await import("./analysis-cache");
  await saveAnalysis("root", START, [line]);
  expect((await cachedAnalysis("root", START))?.lines).toEqual([line]);
  const black = parseGame("1.e4 *").nodes[1].fen;
  expect(await cachedAnalysis("root", black)).toBeNull();
  await saveAnalysis("illegal", START, [{ ...line, pv: ["e2e5"] }]);
  expect(await cachedAnalysis("illegal", START)).toBeNull();
  const mate = "7K/6q1/6k1/8/8/8/8/8 w - - 0 1";
  await saveAnalysis("mate", mate, [{ ...line, score: { type: "mate", value: -0 }, pv: [] }]);
  expect(Object.is((await cachedAnalysis("mate", mate))?.lines[0].score.value, -0)).toBe(true);
  const db = await new Promise<IDBDatabase>((resolve) => { const r = indexedDB.open("freebase-analysis", 1); r.onsuccess = () => resolve(r.result); });
  await new Promise<void>((resolve) => { const tx = db.transaction("positions", "readwrite"); const store = tx.objectStore("positions"); for (let n = 0; n < 2000; n++) store.put({ key: `old${n}`, savedAt: n, lines: [line] }); tx.oncomplete = () => resolve(); });
  await saveAnalysis("newest", START, [line]);
  const count = await new Promise<number>((resolve) => { const r = db.transaction("positions").objectStore("positions").count(); r.onsuccess = () => resolve(r.result); });
  expect(count).toBe(2000);
  expect(await cachedAnalysis("old0", START)).toBeNull();
  expect(await cachedAnalysis("newest", START)).not.toBeNull();
  await clearAnalysisCache();
  expect(await cachedAnalysis("root", START)).toBeNull();
  db.close();
});
