import { test, expect } from "@playwright/test";
const pgn = [
  '[White "Empty"]\n*',
  '[White "Single"]\n[PlyCount "500"]\n1.e4 (1.d4 d5 2.c4 e6 3.Nc3) *',
  '[White "Pair"]\n1.d4 d5 *',
  '[White "Longer"]\n1.c4 e5 2.Nc3 *',
  '[White "Endgame"]\n[FEN "7k/8/8/8/8/8/p7/7K b - - 0 83"]\n83...a1=Q+ 84.Kh2 Qb2+ *',
].join('\n\n');
for (const bulk of [false, true]) test(`game-length bounds use played mainline moves and combine with indexed filters (${bulk ? "native" : "row"})`, async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(async ({ pgn, bulk }) => {
    const base = "/freebase/src/", { DatabaseClient } = await import(base + "database.ts"), { START } = await import(base + "model.ts");
    const client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "Lengths" });
      await client.request("import", { db: lib.id, text: pgn, bulk });
      const searches = [{ maxMoves: 0 }, { minMoves: 1, maxMoves: 1 }, { minMoves: 2 }, { minMoves: 2, position: START }, { maxMoves: 1, headerText: "single" }, { minMoves: 3, maxMoves: 1 }];
      const counts = [];
      for (const search of searches) counts.push((await client.request("query", { db: lib.id, search, offset: 0, limit: 50 })).count);
      return counts;
    } finally { client.close(); }
  }, { pgn, bulk });
  expect(result).toEqual([1, 2, 2, 1, 1, 0]);
});
test("game length filters are visible, remember zero bounds and survive saved-search reload", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({ name: "lengths.pgn", mimeType: "text/plain", buffer: Buffer.from(pgn) });
  await expect(page.getByRole("status")).toContainText("5 games imported");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.locator(".fb-extra-filters > summary").click();
  await page.getByLabel("Maximum moves", { exact: true }).fill("0");
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(1);
  await expect(page.locator(".fb-game-table")).toContainText("Empty");
  await page.locator(".fb-saved-searches > summary").click();
  await page.getByLabel("Search name", { exact: true }).fill("Positions only");
  await page.getByRole("button", { name: "Save current search", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.locator(".fb-saved-searches > summary").click();
  await page.getByLabel("Saved search", { exact: true }).selectOption("Positions only");
  await page.getByRole("button", { name: "Load search", exact: true }).click();
  await page.locator(".fb-extra-filters > summary").click();
  await expect(page.getByLabel("Maximum moves", { exact: true })).toHaveValue("0");
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(1);
});
