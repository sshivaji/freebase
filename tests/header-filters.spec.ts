import { test, expect } from "@playwright/test";

const games = [
  '[White "Alpha"]\n[Black "Beta"]\n[WhiteElo "2400"]\n[BlackElo "2600"]\n[Site "New York"]\n[Annotator "Coach One"]\n[Source "Archive A"]\n[Round "1"]\n1.e4 e5 *',
  '[White "Beta"]\n[Black "Alpha"]\n[WhiteElo "2550"]\n[BlackElo "2450"]\n[Site "London"]\n[Annotator "Coach Two"]\n[Source "Archive B"]\n[Round "2"]\n1.d4 d5 *',
  '[White "Alpha"]\n[Black "Gamma"]\n[WhiteElo "2300"]\n[BlackElo "2500"]\n[Site "New York"]\n[Annotator "Coach Two"]\n[Source "Archive A"]\n[Round "3"]\n1.c4 e5 *',
  '[White "Beta"]\n[Black "Alpha"]\n[WhiteElo "0"]\n[BlackElo "?"]\n1.Nf3 Nf6 *',
].join('\n\n');

for (const bulk of [false, true]) test(`extended header filters compose with positions and sorted exports (${bulk ? "native" : "row"})`, async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(async ({ bulk, text }) => {
    const base = "/freebase/src/", { DatabaseClient } = await import(base + "database.ts"), { START, parseGame } = await import(base + "model.ts");
    const client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "Header filters" });
      await client.request("import", { db: lib.id, text, bulk });
      const searches = [
        { white: " alpha " }, { white: "Alpha", ignoreColors: true }, { white: "Alpha", black: "Beta", ignoreColors: true },
        { black: "Al", ignoreColors: true }, { white: "Alpha", black: "Beta", ignoreColors: true, whiteMin: 2500, blackMax: 2500 },
        { site: "york", annotator: "two", source: "archive a", round: "3" }, { whiteMax: 0 }, { whiteMin: 0 },
        { position: START, whiteMin: 2500 }, { position: START, whiteMax: 0 }, { source: "Missing" },
        { headerText: "alp", white: "Beta", ignoreColors: true, blackMin: 2400 },
      ];
      const counts = [];
      for (const search of searches) counts.push((await client.request("query", { db: lib.id, search, offset: 0, limit: 50 })).count);
      const search = { white: "Alpha", black: "Beta", ignoreColors: true }, sort = { column: "whiteElo", direction: "desc" };
      const sorted = await client.request("query", { db: lib.id, search, sort, offset: 0, limit: 50 });
      const exported = await (await client.request("export", { db: lib.id, search, sort })).text();
      return { counts, ordered: sorted.rows.map((r: any) => r.headers.WhiteElo), first: parseGame(exported.split(/\n\n(?=\[)/)[0]).headers.White };
    } finally { client.close(); }
  }, { bulk, text: games });
  expect(result.counts).toEqual([2, 4, 3, 4, 1, 1, 0, 3, 1, 0, 0, 2]);
  expect(result.ordered).toEqual(["2550", "2400", "0"]); expect(result.first).toBe("Beta");
});

test("old native catalogs filter the added fields without reading PGN records", async ({ page }) => {
  await page.goto("./");
  const counts = await page.evaluate(async (text) => {
    const base = "/freebase/src/", { DatabaseClient } = await import(base + "database.ts"), { readBinary, storeBinary } = await import(base + "storage-binary.ts"), { packed } = await import(base + "bulk-catalog.ts");
    const client = new DatabaseClient(), lib = await client.request("create", { name: "Old catalog" });
    await client.request("import", { db: lib.id, text, bulk: true }); client.close();
    const database: IDBDatabase = await new Promise((resolve, reject) => { const r = indexedDB.open("chesswizard-freebase"); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const blocks: any[] = await new Promise((resolve, reject) => { const r = database.transaction("nativeBlocks").objectStore("nativeBlocks").getAll(); r.onsuccess = () => resolve(readBinary(r.result)); r.onerror = () => reject(r.error); });
    for (const block of blocks) {
      const catalog = await new Response(block.catalog.stream().pipeThrough(new DecompressionStream("gzip"))).json();
      for (const key of ["Site", "Round", "Annotator", "Source", "WhiteElo", "BlackElo"]) if (catalog.columns[key]) delete catalog.columns[key].postings;
      const stored = await storeBinary({ ...block, pgn: new Blob(["Movetext is deliberately unavailable in this compatibility test"]), catalog: await packed(catalog) });
      await new Promise<void>((resolve, reject) => { const tx = database.transaction("nativeBlocks", "readwrite"); tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); tx.objectStore("nativeBlocks").put(stored); });
    }
    database.close();
    const reader = new DatabaseClient();
    try {
      const searches = [{ site: "york" }, { whiteMin: 2500 }, { annotator: "two", source: "archive a" }, { round: "2" }];
      return await Promise.all(searches.map(async (search) => (await reader.request("query", { db: lib.id, search, offset: 0, limit: 50 })).count));
    } finally { reader.close(); }
  }, games);
  expect(counts).toEqual([2, 1, 1, 1]);
});

test("additional filters are usable and survive a named-search reload", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({ name: "filters.pgn", mimeType: "text/plain", buffer: Buffer.from(games) });
  await expect(page.getByRole("status")).toContainText("4 games imported");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("white", { exact: true }).fill("Alpha");
  await page.getByLabel("black", { exact: true }).fill("Beta");
  await page.getByLabel("Players in either color", { exact: true }).check();
  await expect(page.locator(".fb-games-head")).toContainText("3 of 4");
  await page.getByText("More header filters", { exact: true }).click();
  await page.getByLabel("White Elo minimum", { exact: true }).fill("2500");
  await page.getByLabel("Source", { exact: true }).fill("Archive B");
  await expect(page.locator(".fb-games-head")).toContainText("1 of 4");
  await expect(page.locator(".fb-game-table tbody")).toContainText("Beta");
  const presets = page.locator(".fb-saved-searches");
  await presets.locator("summary").click();
  await presets.getByLabel("Search name", { exact: true }).fill("Both colors, rated");
  await presets.getByRole("button", { name: "Save current search", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await presets.locator("summary").click();
  await presets.getByLabel("Saved search", { exact: true }).selectOption("Both colors, rated");
  await presets.getByRole("button", { name: "Load search", exact: true }).click();
  await expect(page.locator(".fb-games-head")).toContainText("1 of 4");
  await expect(page.getByLabel("Players in either color", { exact: true })).toBeChecked();
  await page.getByText("More header filters", { exact: true }).click();
  await expect(page.getByLabel("Source", { exact: true })).toHaveValue("Archive B");
  await expect(page.getByLabel("White Elo minimum", { exact: true })).toHaveValue("2500");
});
