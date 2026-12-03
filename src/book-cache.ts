import { supportsStoredBlobs } from "./storage-binary";

export const BOOK_CACHE = "freebase-opening-books-v2";
export interface BookCache {
  match(url: string): Promise<Response | undefined>;
  put(url: string, response: Response): Promise<void>;
  delete(url: string): Promise<boolean>;
  keys(): Promise<readonly Request[]>;
  needsWrite?(url: string): boolean;
}
interface Asset { url: string; bytes: ArrayBuffer; headers: [string, string][] }
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("freebase-default-book", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("assets", { keyPath: "url" });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
async function request<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("assets", mode);
    tx.oncomplete = () => { db.close(); resolve(result.result); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error("Opening-book storage failed")); };
    let result: IDBRequest<T>;
    try { result = action(tx.objectStore("assets")); }
    catch (e) { tx.abort(); db.close(); reject(e); }
  });
}
class BinaryBookCache implements BookCache {
  private pending = new Set<string>();
  constructor(private legacy?: Cache) {}
  async match(url: string) {
    const asset = await request<Asset | undefined>("readonly", (store) => store.get(url));
    if (asset) return new Response(asset.bytes, { headers: asset.headers });
    const old = await this.legacy?.match(url).catch(() => undefined);
    if (old) {
      this.pending.add(url);
      // Upgrade an existing cache only after a successful durable write.
      try { await this.put(url, old.clone()); await this.legacy?.delete(url); } catch { /* Keep old data usable. */ }
    }
    return old;
  }
  async put(url: string, response: Response) {
    const record: Asset = { url, bytes: await response.arrayBuffer(), headers: [...response.headers] };
    await request("readwrite", (store) => store.put(record));
    this.pending.delete(url);
  }
  needsWrite(url: string) { return this.pending.has(url); }
  async delete(url: string) {
    await request("readwrite", (store) => store.delete(url));
    await this.legacy?.delete(url).catch(() => {});
    return true;
  }
  async keys() {
    const urls = await request<IDBValidKey[]>("readonly", (store) => store.getAllKeys());
    return urls.map((url) => new Request(String(url)));
  }
}
/** WebKit's ephemeral mode rejects stored Blobs and also drops CacheStorage
 * across reload. Use the existing capability probe rather than browser sniffing.
 * The fallback stores the same compressed file once, as an IndexedDB buffer. */
export async function bookCache(): Promise<BookCache | undefined> {
  let cache: Cache | undefined;
  try { cache = await caches.open(BOOK_CACHE); } catch { /* Optional cache. */ }
  try {
    if (!cache || !await supportsStoredBlobs()) {
      const db = await database(); db.close();
      return new BinaryBookCache(cache);
    }
  } catch { /* Full or disabled storage: retain a usable CacheStorage if any. */ }
  return cache;
}
