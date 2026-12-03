/** Some browser storage modes reject Blob/File records (including WebKit's
 * ephemeral store). Probe once per worker; retain cheap Blob handles wherever
 * supported. The fallback copies only the current bounded import batch. */
interface StoredBinary {
  freebaseBinary: 1;
  bytes: ArrayBuffer;
  type: string;
  name?: string;
  modified?: number;
}
export type Stored<T> = { [K in keyof T]: T[K] extends Blob ? T[K] | StoredBinary : T[K] };
let capability: Promise<boolean> | undefined;
export function supportsStoredBlobs(): Promise<boolean> {
  return capability ||= new Promise<boolean>((resolve, reject) => {
    const opening = indexedDB.open("freebase-storage-check", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("probe");
    opening.onerror = () => { capability = undefined; reject(opening.error || new Error("Browser storage unavailable")); };
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction("probe", "readwrite");
      const finish = (ok: boolean) => { db.close(); resolve(ok); };
      tx.oncomplete = () => finish(true);
      tx.onabort = () => finish(false);
      // Let the failed request abort before resolving; tx.error may still be
      // null while the request's error bubbles through the transaction.
      try { tx.objectStore("probe").put(new Blob(["freebase"]), "blob"); }
      catch { tx.abort(); }
    };
  });
}

export async function storeBinary<T extends object>(record: T): Promise<Stored<T>> {
  if (await supportsStoredBlobs()) return record;
  const copy = { ...record } as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (!(value instanceof Blob)) continue;
    const packed: StoredBinary = { freebaseBinary: 1, bytes: await value.arrayBuffer(), type: value.type };
    if (value instanceof File) { packed.name = value.name; packed.modified = value.lastModified; }
    copy[key] = packed;
  }
  return copy as Stored<T>;
}

/** Restore direct binary fields on records/getAll arrays, accepting the original
 * Blob schema too. No database migration or rewriting existing games is needed. */
export function readBinary<T>(value: unknown): T {
  if (Array.isArray(value)) return value.map((item) => readBinary(item)) as T;
  if (value && typeof value === "object") {
    for (const [key, field] of Object.entries(value)) {
      if (field?.freebaseBinary !== 1 || !(field.bytes instanceof ArrayBuffer)) continue;
      (value as Record<string, unknown>)[key] = typeof field.name === "string"
        ? new File([field.bytes], field.name, { type: field.type, lastModified: field.modified })
        : new Blob([field.bytes], { type: field.type });
    }
  }
  return value as T;
}

export function storageError(tx: IDBTransaction, event?: Event): Error | DOMException {
  return tx.error || (event?.target as IDBRequest | undefined)?.error || new Error("Database storage request failed");
}
