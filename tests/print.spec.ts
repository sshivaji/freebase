import { test, expect } from "@playwright/test";

test("mark a diagram, preview annotations and export a complete game and rendered images", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toBeVisible();
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByLabel("PGN text").fill('[White "Print tester"]\n1.e4 {Central space} e5 (1...c5 2.Nf3) 2.Nf3 Nc6 *');
  await page.getByRole("button", { name: "Open as game" }).click();
  const notation = page.getByLabel("Game notation");
  await notation.getByRole("button", { name: "1. e4", exact: true }).click();
  await page.locator(".fb-annotation-tools summary").click();
  await page.getByRole("button", { name: "Insert diagram", exact: true }).click();
  await expect(notation.getByRole("img", { name: "Position after 1. e4" })).toBeVisible();
  await page.getByRole("button", { name: /^Save game/ }).click();
  await page.locator("summary", { hasText: "More" }).click();
  await page.getByRole("button", { name: "Print game / Export diagram…", exact: true }).click();
  const dialog = page.getByRole("dialog"), preview = page.frameLocator('iframe[title="Printable game preview"]');
  await expect(preview.locator("h1")).toContainText("Print tester");
  await expect(preview.locator("main")).toContainText("Central space");
  await expect(preview.locator(".variation")).toContainText("c5");
  await expect.poll(() => preview.locator("img").first().evaluate((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0)).toBe(true);
  await dialog.getByLabel("Variations", { exact: true }).uncheck();
  await expect(preview.locator(".variation")).toHaveCount(0);
  await dialog.getByLabel("Comments and evaluations").uncheck();
  await expect(preview.locator("main")).not.toContainText("Central space");
  for (const [button, name] of [['Download readable game', 'chess-game.html'], ['Diagram SVG', 'chess-position.svg'], ['Diagram PNG', 'chess-position.png']]) {
    const downloaded = page.waitForEvent("download");
    await dialog.getByRole("button", { name: button, exact: true }).click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toBe(name); expect(await file.failure()).toBeNull();
    const stream = await file.createReadStream(); const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
    const bytes = Buffer.concat(chunks);
    expect(bytes.length).toBeGreaterThan(1000);
    if (name.endsWith('.png')) expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  }
  await expect(dialog.getByRole("button", { name: "Print / Save as PDF", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(notation.getByRole("img")).toHaveCount(0);
});

for (const bulk of [false, true]) test(`print selection is sorted, bounded and leaves stored games unchanged (${bulk ? 'native' : 'row'})`, async ({ page }) => {
  await page.goto('./');
  const result = await page.evaluate(async (bulk) => {
    const base = '/freebase/src/', { DatabaseClient } = await import(base + 'database.ts');
    const client = new DatabaseClient();
    try {
      const lib = await client.request('create', { name: 'Printing' });
      const other = await client.request('create', { name: 'Other' });
      const pgn = Array.from({ length: 102 }, (_, i) => `[White "Player ${i}"]\n[Event "${i < 3 ? 'Chosen' : 'Others'}"]\n[Date "${2000 + i}.01.01"]\n1.e4 {Preserved} e5 (1...c5) 2.Nf3 *`).join('\n\n');
      await client.request('import', { db: lib.id, text: pgn, bulk });
      const query = await client.request('query', { db: lib.id, offset: 0, limit: 10 });
      const sort = { column: 'date', direction: 'desc' };
      const selected = await client.request('printGames', { db: lib.id, ids: [query.rows[0].id, query.rows[2].id, query.rows[0].id], sort });
      const filtered = await client.request('printGames', { db: lib.id, search: { eventExact: true, event: 'Chosen' }, sort });
      const errors = [];
      for (const args of [{ db: lib.id }, { db: lib.id, ids: [] }, { db: other.id, ids: [query.rows[0].id] }]) {
        try { await client.request('printGames', args); errors.push('unexpected success'); } catch (e) { errors.push(String(e)); }
      }
      const before = await client.request('export', { db: lib.id });
      const cancelling = client.request('printGames', { db: lib.id, search: { eventExact: true, event: 'Chosen' } });
      // Queue cancellation before this tiny selection can finish in the worker.
      cancelling.cancel();
      let cancelled = ''; try { await cancelling; } catch (e) { cancelled = String(e); }
      const after = await client.request('export', { db: lib.id });
      return { selected: selected.map((g: any) => [g.tree.headers.White, g.number]), filtered: filtered.map((g: any) => g.tree.headers.White), errors, cancelled, same: await before.text() === await after.text() };
    } finally { client.close(); }
  }, bulk);
  expect(result.selected).toEqual([['Player 2', 3], ['Player 0', 1]]);
  expect(result.filtered).toEqual(['Player 2', 'Player 1', 'Player 0']);
  expect(result.errors[0]).toContain('100 games'); expect(result.errors[1]).toContain('No games'); expect(result.errors[2]).toContain('no longer');
  expect(result.cancelled).toContain('cancelled'); expect(result.same).toBe(true);
});

test('print selected and filtered games with opening excerpts, contents and offline HTML', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('button', { name: '＋ Open database', exact: true })).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({ name: 'print-collection.pgn', mimeType: 'text/plain', buffer: Buffer.from('[White "Earlier"]\n[Event "Print study"]\n[Date "2020.01.01"]\n1.e4 {Space} e5 (1...c5 2.Nf3) 2.Bc4 Nc6 *\n\n[White "Latest"]\n[Event "Print study"]\n[Date "2025.01.01"]\n1.d4 d5 2.c4 e6 *\n\n[White "Excluded"]\n[Event "Other"]\n1.c4 *') });
  const rows = page.locator('.fb-game-table tbody tr');
  await expect(rows).toHaveCount(3);
  await page.getByLabel('Search games').fill('Print study');
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: 'Sort by Date', exact: true }).click();
  await expect(rows.first()).toContainText('Latest');
  await page.getByLabel('Select visible games').check();
  const menu = page.locator('summary', { hasText: 'Database actions' });
  await menu.click();
  await page.getByRole('button', { name: 'Print selected games…', exact: true }).click();
  const dialog = page.getByRole('dialog'), preview = page.frameLocator('iframe[title="Printable game preview"]');
  await expect(dialog.getByRole('heading')).toHaveText('Print 2 games');
  await expect(preview.locator('article h1')).toHaveText(['Latest — ?', 'Earlier — ?']);
  await expect(preview.getByRole('navigation')).toContainText('Earlier');
  await expect(preview.locator('article').nth(1)).toContainText('Space');
  await expect(preview.locator('.variation')).toContainText('Nf3');
  await dialog.getByLabel('First moves per game (0 = all)').fill('1');
  await expect(preview.locator('main').first()).not.toContainText('c4');
  await expect(preview.locator('main').first()).toContainText('Excerpt');
  await expect(preview.locator('.variation')).not.toContainText('Nf3');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download readable games', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('chess-games.html'); expect(await file.failure()).toBeNull();
  const chunks: Buffer[] = []; for await (const chunk of (await file.createReadStream())!) chunks.push(Buffer.from(chunk));
  const html = Buffer.concat(chunks).toString();
  expect(html).toContain('break-before:page'); expect(html).toContain('href="#game-2"'); expect(html).not.toContain('<script'); expect(html).not.toContain('Excluded');
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(rows).toHaveCount(2);
  await menu.click(); await page.getByRole('button', { name: 'Print filtered games…', exact: true }).click();
  await expect(dialog.getByRole('heading')).toHaveText('Print 2 games');
  await expect(preview.locator('article h1')).toHaveText(['Latest — ?', 'Earlier — ?']);
  await expect(preview.locator('main').first()).toContainText('c4');
  await expect(dialog.getByRole('button', { name: 'Print / Save as PDF', exact: true })).toBeEnabled();
});
