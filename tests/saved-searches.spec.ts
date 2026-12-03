import { test, expect } from "@playwright/test";

test("named filters and sort order survive reload and can be used on another database", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toBeVisible();
  const games = ['[White "Shulman"]\n[Date "2024.01.01"]\n1.e4 e5 *', '[White "Someone"]\n[Date "2025.01.01"]\n1.d4 d5 *', '[White "Shulman"]\n[Date "2026.01.01"]\n1.e4 c5 *'].join('\n\n');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'Search source.pgn', mimeType: 'application/x-chess-pgn', buffer: Buffer.from(games) });
  await expect(page.getByRole('status')).toContainText('3 games imported');
  await page.getByLabel('Search games', { exact: true }).fill('Shulman');
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Sort by Date', exact: true }).click();
  await expect(page.locator('.fb-game-table tbody tr').first()).toContainText('2026.01.01');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  const presets = page.locator('.fb-saved-searches');
  await presets.locator('summary').click();
  await presets.getByLabel('Search name', { exact: true }).fill('Shulman newest');
  await presets.getByRole('button', { name: 'Save current search', exact: true }).click();
  await expect(presets).toContainText('Saved “Shulman newest”');
  await page.reload();
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await presets.locator('summary').click();
  await presets.getByLabel('Saved search', { exact: true }).selectOption('Shulman newest');
  await presets.getByRole('button', { name: 'Load search', exact: true }).click();
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(2);
  await expect(page.locator('.fb-game-table tbody tr').first()).toContainText('2026.01.01');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'Another source.pgn', mimeType: 'application/x-chess-pgn', buffer: Buffer.from(games) });
  await expect(page.getByRole('status')).toContainText('3 games imported');
  if (!(await presets.isVisible())) await page.getByRole('button', { name: 'Filters', exact: true }).click();
  if (!(await presets.evaluate((e) => (e as HTMLDetailsElement).open))) await presets.locator('summary').click();
  await presets.getByLabel('Saved search', { exact: true }).selectOption('Shulman newest');
  await presets.getByRole('button', { name: 'Load search', exact: true }).click();
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(2);
  await expect(page.locator('.fb-game-table tbody tr').first()).toContainText('2026.01.01');
  await presets.getByRole('button', { name: 'Delete saved search', exact: true }).click();
  await expect(presets.getByLabel('Saved search', { exact: true }).locator('option')).toHaveCount(1);
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(2); // deletion doesn't clear the active query
});
