import { storeBinary, readBinary, storageError } from "./storage-binary";
export interface SavedBook { id: string; name: string; file: File; created: number }
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("freebase-books", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("books", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("books", mode), request = action(tx.objectStore("books"));
    tx.oncomplete = () => { db.close(); resolve(readBinary<T>(request.result)); };
    tx.onabort = tx.onerror = (event) => { db.close(); reject(storageError(tx, event)); };
  });
}
export const listBooks = () => transaction<SavedBook[]>("readonly", (s) => s.getAll());
export async function saveBook(file: File): Promise<SavedBook> {
  if (!file.size || file.size % 16) throw new Error("Invalid Polyglot book: entries must be 16 bytes.");
  const book = { id: crypto.randomUUID(), name: file.name, file, created: Date.now() };
  const stored = await storeBinary(book);
  await transaction("readwrite", (s) => s.put(stored));
  return book;
}
export const deleteBook = (id: string) => transaction("readwrite", (s) => s.delete(id));
