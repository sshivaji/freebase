import { BulkIndex } from "./bulk-index";
import { mergeBookCounts } from "./book-counts";
import type { BookBuildOptions } from "./book-builder";
self.onmessage = async ({ data }: MessageEvent<{ source: Blob; options: BookBuildOptions }>) => {
  try {
    const { source, options } = data;
    if (!Number.isInteger(options.moves) || options.moves < 1 || options.moves > 400 || !Number.isInteger(options.minGames) || options.minGames < 1)
      throw new Error("Choose 1–400 moves and a minimum frequency of at least one game.");
    const start = performance.now(), native = new BulkIndex(), runs: Blob[] = [], errors: string[] = [];
    let offset = 0, size = 4 * 1024 * 1024, games = 0, rejected = 0;
    const report = (message: string) => self.postMessage({ progress: { message, completed: offset, total: source.size } });
    while (offset < source.size) {
      report(`Building book · ${games.toLocaleString()} games checked…`);
      const bytes = new Uint8Array(await source.slice(offset, offset + size).arrayBuffer());
      const result = await native.book(bytes, offset + bytes.length >= source.size, options.moves * 2, options.variations);
      if (!result.meta.consumed) {
        if (size >= 8 * 1024 * 1024 || offset + bytes.length >= source.size) throw new Error(`Cannot read a complete PGN game near byte ${offset}. No book was saved.`);
        size *= 2; continue;
      }
      for (const game of result.meta.games) {
        if (game.error) { rejected++; if (errors.length < 10) errors.push(game.error); }
        else games++;
      }
      if (result.counts.size) runs.push(result.counts);
      offset += result.meta.consumed; size = 4 * 1024 * 1024;
    }
    report("Combining book positions…");
    const result = await mergeBookCounts(runs, options.minGames, (positions) => report(`Combining book · ${positions.toLocaleString()} positions…`));
    if (!result.moves) throw new Error("No book moves meet these settings. Try a lower minimum frequency or a different game selection.");
    self.postMessage({ result: { ...result, games, rejected, errors, elapsedMs: performance.now() - start } });
  } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
