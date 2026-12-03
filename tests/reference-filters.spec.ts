import { test, expect } from "@playwright/test";

for (const bulk of [false, true]) test(`reference filters change both statistics and matching games (${bulk ? "native" : "row"})`, async ({ page }) => {
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toBeVisible();
  await page.evaluate(async (bulk) => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "Reference filtering" });
      const games = [
        ['Strong White', '2025.01.01', 2500, '1-0', '1.e4 e5'],
        ['Strong Black', '2024.01.01', 2600, '0-1', '1.e4 c5'],
        ['Strong Draw', '2023.01.01', 2400, '1/2-1/2', '1.d4 d5'],
        ['Historic', '1990.01.01', 2700, '0-1', '1.d4 Nf6'],
        ['Amateur', '2025.01.01', 1800, '0-1', '1.e4 e5'],
        ['Unrated', '2025.01.01', 0, '*', '1.e4 e6'],
      ];
      await client.request("import", { db: lib.id, bulk, text: games.map(([name, date, rating, result, line]) =>
        `[White "${name}"]\n[Black "Opponent"]\n[Date "${date}"]\n[WhiteElo "${rating}"]\n[BlackElo "${rating}"]\n[Result "${result}"]\n${line} ${result}`).join("\n\n") });
      localStorage.setItem("freebase.active", lib.id);
    } finally { client.close(); }
  }, bulk);
  await page.reload();
  await page.getByRole("button", { name: "Database tree", exact: true }).click();
  const tree = page.locator(".fb-tree");
  await expect(tree).toContainText("6 matching games");
  await tree.locator("summary", { hasText: "Reference filters" }).click();
  await tree.getByLabel("Reference minimum average Elo").fill("2400");
  await tree.getByLabel("Reference from", { exact: true }).fill("2020-01-01");
  await expect(tree).toContainText("3 matching games");
  const e4 = tree.locator("tr").filter({ has: page.getByRole("button", { name: "e4", exact: true }) });
  await expect(e4).toContainText("66.7%");
  await expect(e4).toContainText("50.0%");
  await tree.getByRole("button", { name: "Show games with this position", exact: true }).click();
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(3);
  await expect(page.locator(".fb-games-head")).toContainText("3 of 6");
  await page.getByLabel("Search games", { exact: true }).fill("Strong White");
  await tree.getByLabel("Use game-list filters").check();
  await expect(tree).toContainText("1 matching games");
  await expect(e4).toContainText("100.0%");
  await tree.getByRole("button", { name: "Clear reference filters", exact: true }).click();
  await expect(tree).toContainText("6 matching games");
  // Clearing reference controls does not silently discard the separate game-list search.
  await expect(page.getByLabel("Search games", { exact: true })).toHaveValue("Strong White");
});

for (const bulk of [false, true]) test(`reference ratings follow the mover, exclude missing values and respect repetitions and filters (${bulk ? "native" : "row"})`, async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.fb-db.active')).toBeVisible();
  const counts = await page.evaluate(async (bulk) => {
    const base = '/freebase/src/', { DatabaseClient } = await import(base + 'database.ts'), { START } = await import(base + 'model.ts');
    const client = new DatabaseClient();
    try {
      const lib = await client.request('create', { name: 'Reference details' });
      const games = [
        ['One', '2020.??.??', '2400', '2600', '1.Nf3 (1.d4 d5) Nf6 2.Ng1 Ng8 3.Nf3 Nf6 1-0'],
        ['Two', '2022.01.01', '2600', '2800', '1.Nf3 Nf6 0-1'],
        ['Unknown', '2025.01.01', '?', '2700', '1.Nf3 Nf6 *'],
        ['Other', '????.??.??', '0', '?', '1.e4 e5 *'],
      ];
      await client.request('import', { db: lib.id, bulk, text: games.map(([name, date, w, b, moves]) => `[White "${name}"]\n[Black "Opponent"]\n[Date "${date}"]\n[WhiteElo "${w}"]\n[BlackElo "${b}"]\n${moves}`).join('\n\n') });
      const simple = await client.request('tree', { db: lib.id, fen: START });
      const detailed = await client.request('tree', { db: lib.id, fen: START, details: true });
      localStorage.setItem('freebase.active', lib.id);
      return { simple: simple.moves.map((m: any) => [m.uci, m.games]), detailed: detailed.moves.map((m: any) => [m.uci, m.games]), knight: detailed.moves.find((m: any) => m.uci === 'g1f3').details };
    } finally { client.close(); }
  }, bulk);
  expect(counts.simple).toEqual(counts.detailed);
  expect(counts.knight).toEqual({ eloSum: 5000, ratedGames: 2, latestYear: 2025 });
  await page.reload();
  await page.getByRole('button', { name: 'Database tree', exact: true }).click();
  const tree = page.locator('.fb-tree');
  await expect(tree.getByRole('columnheader', { name: 'Avg Elo', exact: true })).toHaveCount(0);
  await tree.getByLabel('Player ratings and dates').check();
  const nf3 = tree.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'Nf3', exact: true }) });
  await expect(nf3.getByTitle('Based on 2 rated games')).toHaveText('2500');
  await expect(nf3.locator('td').last()).toHaveText('2025');
  const e4 = tree.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'e4', exact: true }) });
  await expect(e4.locator('td').nth(5)).toHaveText('—'); await expect(e4.locator('td').last()).toHaveText('—');
  await nf3.getByRole('button', { name: 'Nf3', exact: true }).click();
  const nf6 = tree.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'Nf6', exact: true }) });
  await expect(nf6.getByTitle('Based on 3 rated games')).toHaveText('2700');
  await tree.locator('summary', { hasText: 'Reference filters' }).click();
  await page.getByLabel('Search games', { exact: true }).fill('Two');
  await tree.getByLabel('Use game-list filters').check();
  await expect(tree).toContainText('1 matching games');
  await expect(nf6.getByTitle('Based on 1 rated games')).toHaveText('2800');
  await expect(nf6.locator('td').last()).toHaveText('2022');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('reference caches invalidate after another worker changes headers or removes games, and searches cancel', async ({ page }) => {
  await page.goto('./');
  const result = await page.evaluate(async () => {
    const base = '/freebase/src/', { DatabaseClient } = await import(base + 'database.ts'), { START } = await import(base + 'model.ts');
    const reader = new DatabaseClient(), writer = new DatabaseClient();
    try {
      const lib = await writer.request('create', { name: 'Changing reference' });
      await writer.request('import', { db: lib.id, bulk: true, text: '[White "One"]\n[WhiteElo "2400"]\n1.e4 e5 *\n\n[White "Two"]\n[WhiteElo "2600"]\n1.e4 c5 *' });
      const query = () => reader.request('tree', { db: lib.id, fen: START, details: true });
      const before = await query(), cached = await query();
      const rows = await writer.request('query', { db: lib.id, offset: 0, limit: 10 });
      await writer.request('editHeaders', { db: lib.id, ids: [rows.rows[0].id], change: { field: 'WhiteElo', value: '2800' } });
      const updated = await query();
      await writer.request('deleteGames', { db: lib.id, ids: [rows.rows[1].id] });
      const deleted = await query();
      const task = reader.request('tree', { db: lib.id, fen: START, details: true, search: { white: 'One' } });
      task.cancel(); let cancelled = ''; try { await task; } catch (e) { cancelled = String(e); }
      return { before, cached, updated, deleted, cancelled, retry: await query() };
    } finally { reader.close(); writer.close(); }
  });
  expect(result.cached).toEqual(result.before);
  expect(result.before.moves[0].details.eloSum).toBe(5000);
  expect(result.updated.moves[0].details.eloSum).toBe(5400);
  expect(result.deleted.total).toBe(1);
  expect(result.deleted.moves[0].details).toMatchObject({ eloSum: 2800, ratedGames: 1 });
  expect(result.cancelled).toContain('cancelled'); expect(result.retry).toEqual(result.deleted);
});
