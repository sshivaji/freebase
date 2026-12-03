export interface BookBuildOptions { moves: number; minGames: number; variations: boolean }
export interface BookBuildProgress { message: string; completed?: number; total?: number }
export interface BuiltBook { blob: Blob; games: number; rejected: number; positions: number; moves: number; elapsedMs: number; errors: string[] }
export function buildBook(source: Blob, options: BookBuildOptions, onProgress: (p: BookBuildProgress) => void) {
  const worker = new Worker(new URL("./book-builder.worker.ts", import.meta.url), { type: "module" });
  let rejectTask: (error: Error) => void;
  const task = new Promise<BuiltBook>((resolve, reject) => {
    rejectTask = reject;
    worker.onmessage = ({ data }) => {
      if (data.progress) onProgress(data.progress);
      else { worker.terminate(); data.error ? reject(new Error(data.error)) : resolve(data.result); }
    };
    worker.onerror = (event) => { event.preventDefault(); worker.terminate(); reject(new Error(event.message || "Opening book build failed")); };
    worker.onmessageerror = () => { worker.terminate(); reject(new Error("Unable to read the opening book result")); };
    worker.postMessage({ source, options });
  });
  return Object.assign(task, { cancel: () => { worker.terminate(); rejectTask(new Error("Opening book build stopped. Your databases are unchanged.")); } });
}

