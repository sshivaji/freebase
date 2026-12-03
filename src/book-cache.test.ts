import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { bookCache } from "./book-cache";
import { supportsStoredBlobs } from "./storage-binary";

vi.mock("./storage-binary", () => ({ supportsStoredBlobs: vi.fn() }));
const url = "https://example.test/books/millionbase.book";
function legacyCache() {
  const records = new Map<string, Response>();
  return {
    match: async (key: string) => records.get(key)?.clone(),
    put: async (key: string, value: Response) => { records.set(key, value.clone()); },
    delete: async (key: string) => records.delete(key),
    keys: async () => [...records.keys()].map((key) => new Request(key)),
  };
}
beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.mocked(supportsStoredBlobs).mockResolvedValue(false);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test("binary fallback survives a new cache instance and lost CacheStorage without losing bytes", async () => {
  vi.stubGlobal("caches", { open: async () => legacyCache() });
  const cache = (await bookCache())!;
  const bytes = new Uint8Array([0, 255, 17, 128]);
  await cache.put(url, new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } }));
  const reloaded = (await bookCache())!;
  const saved = (await reloaded.match(url))!;
  expect(saved.headers.get("Content-Type")).toBe("application/octet-stream");
  expect(new Uint8Array(await saved.arrayBuffer())).toEqual(bytes);
  expect((await reloaded.keys()).map((r) => r.url)).toEqual([url]);
  await reloaded.delete(url);
  expect(await cache.match(url)).toBeUndefined();
});

test("legacy migration retains the original on failed storage and retries before claiming persistence", async () => {
  const legacy = legacyCache();
  await legacy.put(url, new Response("original bytes"));
  vi.stubGlobal("caches", { open: async () => legacy });
  const cache = (await bookCache())!;
  const original = IDBObjectStore.prototype.put;
  const failure = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value, key) {
    if (this.name === "assets") throw new DOMException("Storage full", "QuotaExceededError");
    return original.call(this, value, key);
  });
  expect(await (await cache.match(url))?.text()).toBe("original bytes");
  expect(cache.needsWrite?.(url)).toBe(true);
  expect(await (await legacy.match(url))?.text()).toBe("original bytes");
  failure.mockRestore();
  expect(await (await cache.match(url))?.text()).toBe("original bytes");
  expect(cache.needsWrite?.(url)).toBe(false);
  expect(await legacy.match(url)).toBeUndefined();
  expect(await (await (await bookCache())!.match(url))?.text()).toBe("original bytes");
});

test("normal caches retain their efficient handles while unavailable CacheStorage uses IndexedDB", async () => {
  const legacy = legacyCache();
  vi.mocked(supportsStoredBlobs).mockResolvedValue(true);
  vi.stubGlobal("caches", { open: async () => legacy });
  expect(await bookCache()).toBe(legacy);
  vi.stubGlobal("caches", undefined);
  const fallback = (await bookCache())!;
  await fallback.put(url, new Response("offline book"));
  expect(await (await fallback.match(url))?.text()).toBe("offline book");
  vi.stubGlobal("indexedDB", { open: () => { throw new Error("Blocked"); } });
  expect(await bookCache()).toBeUndefined();
});
