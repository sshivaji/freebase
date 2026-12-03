import { EpdByteStream } from "./epd";

self.onmessage = async (event: MessageEvent<{ files: File[] }>) => {
  try {
    const files: File[] = [], rejected: { game: number; error: string; pgn: string }[] = [];
    let rejectedCount = 0, converted = 0, read = 0;
    const total = event.data.files.filter((file) => /\.epd$/i.test(file.name)).reduce((n, file) => n + file.size, 0);
    for (const file of event.data.files) {
      if (!/\.epd$/i.test(file.name)) { files.push(file); continue; }
      const parts: Blob[] = [], stream = new EpdByteStream(), reader = file.stream().getReader();
      try {
        while (true) {
          const { value, done } = await reader.read();
          read += value?.byteLength || 0;
          const records = stream.push(value, done);
          const batch: string[] = [];
          for (const record of records) {
            if (record.pgn) { batch.push(record.pgn + "\n\n"); converted++; }
            else {
              rejectedCount++;
              if (rejected.length < 100) rejected.push({ game: record.line, error: `${file.name}, line ${record.line}: ${record.error}`, pgn: record.raw });
            }
          }
          if (batch.length) parts.push(new Blob(batch));
          self.postMessage({ progress: { message: `Reading EPD positions · ${converted.toLocaleString()} checked`, current: read, total } });
          if (done) break;
        }
      } finally { await reader.cancel(); reader.releaseLock(); }
      files.push(new File(parts, file.name + ".pgn", { type: "application/x-chess-pgn" }));
    }
    self.postMessage({ files, rejected, rejectedCount });
  } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
