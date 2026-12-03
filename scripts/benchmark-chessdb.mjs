// An isolated synthetic browser database; never opens personal browser profiles.
import { chromium } from "@playwright/test";
const games = Number(process.env.FREEBASE_BENCH_GAMES || 2000);
if (!Number.isSafeInteger(games) || games < 1)
  throw new Error("Invalid game count");
const base =
  process.env.FREEBASE_BENCH_URL || "http://127.0.0.1:5290/freebase/";
const browser = await chromium.launch({
  executablePath: process.env.FREEBASE_CHROMIUM,
});
try {
  const page = await browser.newPage();
  await page.goto(base);
  const result = await page.evaluate(
    async ({ games, base }) => {
      const { DatabaseClient } = await import(base + "src/database.ts");
      const { parseGame, START } = await import(base + "src/model.ts");
      const client = new DatabaseClient();
      const moves =
        "1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6 8.c3 O-O 9.h3 Nb8 10.d4 Nbd7 11.c4 c6 12.cxb5 axb5 13.Nc3 Bb7 14.Bg5 b4 15.Nb1 h6 16.Bh4 c5 17.dxe5 Nxe4 18.Bxe7 Qxe7 19.exd6 Qf6 20.Nbd2 *";
      const fen = parseGame(moves).nodes.at(-1).fen;
      const texts = Array.from(
        { length: games },
        (_, i) =>
          `[Event "Synthetic ${i}"]\n[White "Player ${i}"]\n[Black "Opponent"]\n[Date "2026.10.11"]\n[Result "*"]\n\n${moves}`,
      ).join("\n\n");
      const library = await client.request("create", {
        name: "Synthetic benchmark",
      });
      let ticks = 0;
      const timer = setInterval(() => ticks++, 20);
      const timed = async (fn) => {
        const start = performance.now();
        const result = await fn();
        return { ms: Math.round(performance.now() - start), result };
      };
      try {
        const imported = await timed(() =>
          client.request("import", { db: library.id, text: texts }),
        );
        const position = await timed(() =>
          client.request("query", {
            db: library.id,
            search: { position: fen },
            offset: 0,
            limit: 50,
          }),
        );
        const headers = await timed(() =>
          client.request("query", {
            db: library.id,
            search: { white: `${games - 1}` },
            offset: 0,
            limit: 50,
          }),
        );
        const tree = await timed(() =>
          client.request("tree", { db: library.id, fen: START }),
        );
        const rebuilt = await timed(() =>
          client.request("reindex", { db: library.id }),
        );
        const after = await timed(() =>
          client.request("tree", { db: library.id, fen: START }),
        );
        const storage = await navigator.storage.estimate();
        if (
          imported.result.imported !== games ||
          position.result.count !== games ||
          tree.result.total !== games ||
          after.result.total !== games ||
          tree.result.moves[0].games !== games
        )
          throw new Error("Benchmark correctness check failed");
        return {
          games,
          pliesPerGame: 39,
          importMs: imported.ms,
          positionSearchMs: position.ms,
          headerSearchMs: headers.ms,
          treeMs: tree.ms,
          rebuildMs: rebuilt.ms,
          treeAfterRebuildMs: after.ms,
          mainThreadTicks: ticks,
          browserStorageBytes: storage.usage,
          index: tree.result.index,
        };
      } finally {
        clearInterval(timer);
        client.close();
      }
    },
    { games, base },
  );
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
