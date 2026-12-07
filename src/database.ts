import { sharedLibrary } from "./existing-library";

export interface Progress {
  message: string;
  current?: number;
  total?: number;
}
const writes = new Set([
  "create",
  "import",
  "save",
  "deleteGames",
  "deleteDatabase",
  "rename",
  "reindex",
  "editHeaders",
  "importTwic",
  "importReferencePack",
  "restoreTrash",
  "purgeTrash",
  "mergeDuplicates",
]);
export class DatabaseClient {
  // A native import occupies its worker briefly for each batch. Keep browsing
  // on a separate reader so already committed games remain usable throughout.
  private reader?: Worker;
  private writer?: Worker;
  private next = 0;
  private closed = false;
  private pending = new Map<
    number,
    {
      worker: Worker;
      resolve: (v: any) => void;
      reject: (e: Error) => void;
      progress?: (p: Progress) => void;
    }
  >();
  private start() {
    const worker = sharedLibrary
      ? new Worker(new URL("src/database.worker.ts?worker_file&type=module", sharedLibrary), { type: "module" })
      : new Worker(new URL("./database.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e) => {
      const p = this.pending.get(e.data.id);
      if (!p || p.worker !== worker) return;
      if (e.data.progress) {
        p.progress?.(e.data.progress);
        return;
      }
      this.pending.delete(e.data.id);
      if (e.data.error) p.reject(new Error(e.data.error));
      else p.resolve(e.data.result);
    };
    worker.onerror = (e) => {
      for (const [id, p] of this.pending)
        if (p.worker === worker) {
          p.reject(new Error(e.message || "Database worker failed"));
          this.pending.delete(id);
        }
      worker.terminate();
      if (this.reader === worker) this.reader = undefined;
      if (this.writer === worker) this.writer = undefined;
    };
    return worker;
  }
  request<T = any>(
    op: string,
    args: unknown = {},
    progress?: (p: Progress) => void,
  ): Promise<T> & { cancel: () => void } {
    if (this.closed)
      return Object.assign(Promise.reject(new Error("Database closed")), {
        cancel: () => {},
      });
    const worker = writes.has(op)
      ? (this.writer ||= this.start())
      : (this.reader ||= this.start());
    const id = ++this.next;
    const promise = new Promise<T>((resolve, reject) => {
      this.pending.set(id, { worker, resolve, reject, progress });
      worker.postMessage({ id, op, args });
    });
    return Object.assign(promise, {
      cancel: () => {
        if (this.pending.has(id)) worker.postMessage({ op: "cancel", args: { id } });
      },
    });
  }
  close() {
    this.closed = true;
    this.reader?.terminate();
    this.writer?.terminate();
    for (const p of this.pending.values())
      p.reject(new Error("Database closed"));
    this.pending.clear();
  }
}
