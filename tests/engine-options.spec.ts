import { test, expect } from '@playwright/test';

test('actual UCI options validate, apply, produce WDL, survive reload and isolate cached searches', async ({ page }) => {
  await page.goto('./');
  const panel = page.getByRole('region', { name: 'Primary engine', exact: true });
  const openSettings = async () => {
    await panel.getByRole('button', { name: 'Settings', exact: true }).click();
    await panel.getByLabel('Depth', { exact: true }).fill('6');
    await panel.locator('.fb-advanced-engine > summary').click();
    await panel.getByRole('button', { name: 'Load engine options', exact: true }).click();
    await expect(panel.getByLabel('Move Overhead', { exact: true })).toBeVisible();
  };
  await openSettings();
  await panel.getByLabel('Move Overhead', { exact: true }).fill('-1');
  await panel.getByRole('button', { name: 'Apply engine options', exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('must be an integer');
  await panel.getByLabel('Move Overhead', { exact: true }).fill('25');
  await panel.getByLabel('UCI_ShowWDL', { exact: true }).check();
  await panel.getByRole('button', { name: 'Apply engine options', exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('Engine options applied');
  await panel.getByRole('button', { name: 'Start analysis', exact: true }).click();
  await expect(panel).toContainText('Search complete');
  await expect(panel.locator('.fb-pv').first()).toContainText('W/D/L');
  await page.reload();
  await openSettings();
  await expect(panel.getByLabel('Move Overhead', { exact: true })).toHaveValue('25');
  await expect(panel.getByLabel('UCI_ShowWDL', { exact: true })).toBeChecked();
  await page.route('**/engines/stockfish-18-lite-single.js', (route) => route.abort());
  await panel.getByRole('button', { name: 'Start analysis', exact: true }).click();
  await expect(panel).toContainText('Search complete · saved');
  await panel.getByRole('button', { name: 'Reset engine options', exact: true }).click();
  await expect(panel.getByRole('alert')).toBeVisible(); // Different parameters cannot reuse the old search.
  await page.unroute('**/engines/stockfish-18-lite-single.js');
  await panel.getByRole('button', { name: 'Stop', exact: true }).click();
  await panel.getByRole('button', { name: 'Start analysis', exact: true }).click();
  await expect(panel).toContainText('Search complete');
  await expect(panel.locator('.fb-pv').first()).not.toContainText('W/D/L');
  await expect(panel.getByLabel('Move Overhead', { exact: true })).toHaveValue('10');
});

test('reusing an engine resets removed overrides and fixed Reckless options remain clear', async ({ page }) => {
  await page.goto('./');
  const result = await page.evaluate(async () => {
    const base = '/freebase/src/';
    const { BrowserEngine } = await import(base + 'engine.ts');
    const { blankGame } = await import(base + 'model.ts');
    const engine = new BrowserEngine('lite');
    try {
      const first = await engine.search(blankGame(), 0, { depth: 6, parameters: { UCI_ShowWDL: 'true' } });
      const second = await engine.search(blankGame(), 0, { depth: 6 });
      return [!!first[0].wdl, !!second[0].wdl];
    } finally { engine.close(); }
  });
  expect(result).toEqual([true, false]);
  const panel = page.getByRole('region', { name: 'Primary engine', exact: true });
  await panel.getByLabel('Engine', { exact: true }).selectOption('reckless');
  await panel.getByRole('button', { name: 'Settings', exact: true }).click();
  await panel.locator('.fb-advanced-engine > summary').click();
  await panel.getByRole('button', { name: 'Load engine options', exact: true }).click();
  await expect(panel).toContainText('No additional adjustable parameters');
  await expect(panel).toContainText('Hash: 16 MB');
});
