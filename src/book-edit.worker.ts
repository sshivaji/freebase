import { editBookPosition, mergeBooks } from "./book-edit";
import type { BookEditProgress } from "./book-edit";
self.onmessage = async ({ data }) => {
  try {
    const report = (progress: BookEditProgress) => self.postMessage({ progress });
    const result = data.mode === "edit" ? await editBookPosition(data.file, data.fen, data.changes, report) : await mergeBooks(data.files, report);
    self.postMessage({ result });
  } catch (e) { self.postMessage({ error: e instanceof Error ? e.message : String(e) }); }
};
