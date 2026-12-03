/** Recovery copies are separate from saved games and never change database revisions. */
export interface Draft {
  id: string;
  db: string;
  updated: number;
  pgn: string;
  path: string[];
  record?: { id: string; revision: number };
  label: string;
}
let connection: Promise<IDBDatabase> | undefined;
function open() {
  return connection ||= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("freebase-recovery", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts", { keyPath: "id" });
    request.onerror = () => { connection = undefined; reject(request.error); };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
  });
}
const result = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
export async function listDrafts(): Promise<Draft[]> {
  const db = await open();
  return (await result(db.transaction("drafts").objectStore("drafts").getAll()))
    .sort((a: Draft, b: Draft) => b.updated - a.updated);
}
async function mutate(action: (store: IDBObjectStore) => void) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("drafts", "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = transaction.onerror = () => reject(transaction.error || new Error("Unable to save recovery copy"));
    action(transaction.objectStore("drafts"));
  });
}
export const saveDraft = (draft: Draft) => mutate((store) => { store.put(draft); });
export const removeDraft = (id: string, updated?: number) => mutate((store) => {
  if (updated === undefined) store.delete(id);
  else {
    const read = store.get(id);
    read.onsuccess = () => { if (read.result?.updated === updated) store.delete(id); };
  }
});
