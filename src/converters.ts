import type { Progress } from "./database";
export interface EpdConversion { files: File[]; rejected: { game: number; error: string; pgn: string }[]; rejectedCount: number }
export function convertEpd(files: File[], progress: (p: Progress) => void): Promise<EpdConversion> & { cancel: () => void } {
  const worker = new Worker(new URL("./epd.worker.ts", import.meta.url), { type: "module" });
  let rejectTask: (error: Error) => void = () => {};
  const task = new Promise<EpdConversion>((resolve, reject) => {
    rejectTask = reject;
    worker.onmessage = (event) => {
      if (event.data.progress) { progress(event.data.progress); return; }
      worker.terminate();
      event.data.error ? reject(new Error(event.data.error)) : resolve(event.data);
    };
    worker.onerror = (event) => { worker.terminate(); reject(new Error(event.message || "Unable to read EPD positions")); };
    worker.postMessage({ files });
  });
  return Object.assign(task, { cancel: () => { worker.terminate(); rejectTask(new Error("EPD import stopped before database indexing.")); } });
}
export function convertChessBase(
  files: File[],
  progress: (p: Progress) => void,
): Promise<{ file: File; warning: string }> & { cancel: () => void } {
  const worker = new Worker(
    new URL("./converters.worker.ts", import.meta.url),
    { type: "module" },
  );
  let rejectTask: (e: Error) => void = () => {};
  const promise = new Promise<{ file: File; warning: string }>(
    (resolve, reject) => {
      rejectTask = reject;
      worker.onmessage = (e) => {
        if ("progress" in e.data) {
          if (e.data.progress) progress({ message: e.data.progress });
        } else {
          worker.terminate();
          e.data.error ? reject(new Error(e.data.error)) : resolve(e.data);
        }
      };
      worker.onerror = (e) => {
        worker.terminate();
        reject(
          new Error(
            e.message || "ChessBase conversion failed in this browser.",
          ),
        );
      };
      worker.postMessage({
        files,
        base: new URL(import.meta.env.BASE_URL, location.href).href,
      });
    },
  );
  return Object.assign(promise, {
    cancel: () => {
      worker.terminate();
      rejectTask(new Error("ChessBase import stopped."));
    },
  });
}
