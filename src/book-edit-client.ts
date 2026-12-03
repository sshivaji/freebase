import type { BookChange, BookEditProgress, BookEditResult } from "./book-edit";
export type BookEditRequest = { mode: "edit"; file: Blob; fen: string; changes: BookChange[] } | { mode: "merge"; files: Blob[] };
export function editBook(request: BookEditRequest, progress: (p: BookEditProgress) => void) {
  const worker = new Worker(new URL("./book-edit.worker.ts", import.meta.url), { type: "module" });
  let fail: (error: Error) => void;
  const task = new Promise<BookEditResult>((resolve, reject) => {
    fail = reject;
    worker.onmessage = ({ data }) => {
      if (data.progress) progress(data.progress);
      else { worker.terminate(); data.error ? reject(new Error(data.error)) : resolve(data.result); }
    };
    worker.onerror = (event) => { event.preventDefault(); worker.terminate(); reject(new Error(event.message || "Book copy failed")); };
    worker.onmessageerror = () => { worker.terminate(); reject(new Error("Unable to read the opening-book result")); };
    worker.postMessage(request);
  });
  return Object.assign(task, { cancel: () => { worker.terminate(); fail(new Error("Stopped. No copy was saved.")); } });
}
