import { Chess } from "chess.js";
import { positionKey } from "./model";
import { bookCache, type BookCache } from "./book-cache";
export { BOOK_CACHE } from "./book-cache";

export const BOOK_VERSION = "millionbase-345-c22b70-v2";
interface Block { offset: number; bytes: number; rawBytes: number }
export interface BookManifest {
  format: number; version: string; name: string; positions: number; moves: number;
  rootGames: number; bytes: number; sha256: string; source: string; attribution: string; coverage: string;
  blocks: Record<string, Block>;
}
export interface ReferenceBookMove {
  uci: string; san: string; games: number; white: number; draws: number; black: number; probability: number;
}
export interface BookStatus {
  phase: "idle" | "loading" | "downloading" | "checking" | "ready" | "error" | "stopped";
  received: number; total: number; saved: boolean; error?: string;
}
type BookRows = Record<string, [string, number, number, number][]>;

/** Stable ASCII FNV-1a block index; exactly matches the offline builder. */
function bookBlock(key: string) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return (hash & 255).toString(16).padStart(2, "0");
}
function validateManifest(value: BookManifest): BookManifest {
  if (value?.format !== 2 || value.version !== BOOK_VERSION || !value.blocks || Object.keys(value.blocks).length !== 256)
    throw new Error("The opening book version is not supported. Reload Freebase and try again.");
  if (!Number.isSafeInteger(value.bytes) || value.bytes <= 0 || value.bytes > 64 * 1024 * 1024 || !/^[a-f0-9]{64}$/.test(value.sha256))
    throw new Error("Invalid opening book manifest.");
  let offset = 0;
  for (let i = 0; i < 256; i++) {
    const entry = value.blocks[i.toString(16).padStart(2, "0")];
    if (!entry || entry.offset !== offset || !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0 || entry.bytes > 2 * 1024 * 1024 ||
        !Number.isSafeInteger(entry.rawBytes) || entry.rawBytes <= 0 || entry.rawBytes > 8 * 1024 * 1024)
      throw new Error("Invalid opening book manifest.");
    offset += entry.bytes;
  }
  if (offset !== value.bytes) throw new Error("Invalid opening book size.");
  return value;
}
async function validBook(blob: Blob, manifest: BookManifest) {
  if (blob.size !== manifest.bytes) return false;
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") === manifest.sha256;
}

/** One background download, one cached blob, bounded local decoding.
 * Navigation shares the download and never restarts it or issues range requests. */
export class DefaultBook {
  readonly base: URL;
  private manifest?: BookManifest;
  private book?: Blob;
  private decoded = new Map<string, BookRows>();
  private flight?: Promise<void>;
  private controller?: AbortController;
  private listeners = new Set<() => void>();
  private status: BookStatus = { phase: "idle", received: 0, total: 0, saved: false };
  constructor(base = new URL(import.meta.env.BASE_URL + `books/${BOOK_VERSION}/`, globalThis.location?.origin || "http://localhost")) {
    this.base = base;
  }
  getSnapshot = () => this.status;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(status: Partial<BookStatus>) {
    this.status = { ...this.status, ...status };
    this.listeners.forEach((listener) => listener());
  }
  stop() { this.controller?.abort(); }
  preload(retry = false): Promise<void> {
    if (this.book) return Promise.resolve();
    if (this.flight) return this.flight;
    if (!retry && ["error", "stopped"].includes(this.status.phase))
      return Promise.reject(new Error(this.status.error || "Book download stopped."));
    const controller = this.controller = new AbortController();
    this.update({ phase: "loading", received: 0, total: 0, saved: false, error: undefined });
    this.flight = this.load(controller.signal).catch((error) => {
      this.update({ phase: controller.signal.aborted ? "stopped" : "error", error: error instanceof Error ? error.message : String(error) });
      throw error;
    }).finally(() => { this.flight = undefined; this.controller = undefined; });
    return this.flight;
  }
  private async info(cache: BookCache | undefined, signal: AbortSignal): Promise<BookManifest> {
    if (this.manifest) return this.manifest;
    const url = new URL("manifest.json", this.base).href;
    const saved = await cache?.match(url).catch(() => undefined);
    if (saved) {
      try { this.manifest = validateManifest(await saved.json()); }
      catch { await cache?.delete(url).catch(() => {}); }
    }
    signal.throwIfAborted();
    if (this.manifest) return this.manifest;
    const response = await fetch(url, { signal, credentials: "omit" });
    if (!response.ok) throw new Error(`MillionBase could not be loaded (${response.status}). Try again when connected.`);
    this.manifest = validateManifest(await response.json());
    return this.manifest;
  }
  private async load(signal: AbortSignal) {
    const cache = await bookCache(), manifest = await this.info(cache, signal);
    this.update({ total: manifest.bytes });
    const url = new URL("millionbase.book", this.base).href;
    let blob: Blob | undefined;
    const saved = await cache?.match(url).catch(() => undefined);
    if (saved) {
      try {
        const candidate = await saved.blob();
        if (await validBook(candidate, manifest)) blob = candidate;
      } catch { /* Broken cache entries are replaced with a fresh download. */ }
    }
    const fromCache = !!blob;
    if (saved && !blob) await cache?.delete(url).catch(() => {});
    signal.throwIfAborted();
    if (!blob) {
      this.update({ phase: "downloading" });
      const response = await fetch(url, { signal, credentials: "omit" });
      if (!response.ok) throw new Error(`MillionBase could not be downloaded (${response.status}). Try again when connected.`);
      if (!response.body) throw new Error("The book download was empty. Try again.");
      const reader = response.body.getReader(), parts: BlobPart[] = [];
      let received = 0, lastUpdate = 0;
      try {
        while (true) {
          signal.throwIfAborted();
          const { value, done } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (received > manifest.bytes) throw new Error("The book download has an unexpected size. Try again.");
          parts.push(value);
          if (performance.now() - lastUpdate > 100 || received === manifest.bytes) {
            this.update({ received }); lastUpdate = performance.now();
          }
        }
      } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
      blob = new Blob(parts, { type: "application/octet-stream" });
      this.update({ phase: "checking", received });
      if (!await validBook(blob, manifest)) throw new Error("The book download was incomplete or damaged. Try again.");
    }
    signal.throwIfAborted();
    let persisted = false;
    if (cache) {
      try {
        // Save the manifest too: future sessions need both files when offline.
        await cache.put(new URL("manifest.json", this.base).href, new Response(JSON.stringify(manifest)));
        if (!fromCache || cache.needsWrite?.(url)) await cache.put(url, new Response(blob));
        persisted = true;
      } catch { /* A full/blocked cache must not prevent in-memory use. */ }
    }
    signal.throwIfAborted();
    this.book = blob;
    this.update({ phase: "ready", received: manifest.bytes, saved: persisted });
    // Retire only the previous default-book cache, after its replacement is safe.
    if (persisted) {
      try { void caches.delete("freebase-opening-books-v1").catch(() => {}); }
      catch { /* CacheStorage may be unavailable while IndexedDB works. */ }
    }
  }
  async lookup(fen: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    await this.preload();
    signal?.throwIfAborted();
    const key = positionKey(fen), id = bookBlock(key), manifest = this.manifest!;
    let rows = this.decoded.get(id);
    if (!rows) {
      const block = manifest.blocks[id], packed = this.book!.slice(block.offset, block.offset + block.bytes);
      if (typeof DecompressionStream === "undefined") throw new Error("This browser needs gzip decompression support to open MillionBase. You can still open a local Polyglot book.");
      const raw = await new Response(packed.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      if (raw.byteLength !== block.rawBytes) throw new Error("Invalid opening book data.");
      rows = JSON.parse(new TextDecoder().decode(raw)) as BookRows;
      signal?.throwIfAborted();
    }
    // The full compressed blob stays small; never expand the whole book into JS objects.
    this.decoded.delete(id); this.decoded.set(id, rows);
    while (this.decoded.size > 8) this.decoded.delete(this.decoded.keys().next().value!);
    signal?.throwIfAborted();
    const board = new Chess(fen), moves: ReferenceBookMove[] = [];
    for (const [uci, white, draws, black] of rows[key] || []) {
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci) || [white, draws, black].some((n) => !Number.isSafeInteger(n) || n < 0) || !white && !draws && !black)
        throw new Error("Invalid opening book move or game count.");
      const m = board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      board.undo();
      moves.push({ uci, san: m.san, games: white + draws + black, white, draws, black, probability: 0 });
    }
    const total = moves.reduce((sum, move) => sum + move.games, 0);
    return { manifest, moves: moves.map((move) => ({ ...move, probability: total ? move.games / total : 0 })).sort((a, b) => b.games - a.games) };
  }
}

export const defaultBook = new DefaultBook();
