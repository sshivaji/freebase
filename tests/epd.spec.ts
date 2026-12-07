import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

test('EPD positions import as searchable studies, replay and export the displayed position', async ({ page }) => {
  await page.goto('./');
  await page.locator('#fb-sidebar').getByRole('button', { name: 'Get databases', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Import files', exact: true })).toBeEnabled();
  const text = [
    '4k3/8/8/8/8/8/8/4K3 b - - hmvc 7; fmvn 23; id "King route"; pv Kf7 Kf2; ce 125;',
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - id "Central choice"; bm d4 e4; c0 "Two candidates";',
    'invalid record',
  ].join('\n');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'positions.epd', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect(page.getByRole('status')).toContainText('2 games imported, 1 games need review');
  await page.getByLabel('Search games', { exact: true }).fill('King route');
  await expect(page.locator('.fb-games-head')).toContainText('1 of 2');
  await page.getByRole('row', { name: 'Open ? – ?', exact: true }).click();
  await expect(page.locator('.fb-notation')).toContainText('EPD evaluation (White): -1.25');
  await page.getByRole('button', { name: 'Next move', exact: true }).click();
  await expect(page.locator('.fb-navigation')).toContainText('23… ♔f7');
  await page.locator('.fb-toolbar summary').click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export position as EPD', exact: true }).click();
  const download = await pending, stream = (await download.createReadStream())!;
  const parts: Buffer[] = [];
  for await (const part of stream) parts.push(part);
  const exported = Buffer.concat(parts).toString();
  expect(download.suggestedFilename()).toBe('position.epd');
  expect(exported).toContain('8/5k2/8/8/8/8/8/4K3 w - -');
  expect(exported).toContain('fmvn 24; hmvc 8;');
  expect(exported).toContain('pv Kf2;');
  await page.reload();
  await page.locator('#fb-sidebar').getByRole('button', { name: /^positions\b/ }).click();
  await page.getByLabel('Search games', { exact: true }).fill('Central choice');
  await expect(page.locator('.fb-games-head')).toContainText('1 of 2');
  await page.getByRole('row', { name: 'Open ? – ?', exact: true }).click();
  await expect(page.locator('.fb-notation')).toContainText('Two candidates');
  await expect(page.locator('.fb-notation').getByRole('button', { name: '1. e4', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a mixed selection keeps CBV, PGN and EPD records and reports ambiguous ChessBase archives', async ({ page }) => {
  await page.goto('./');
  await page.locator('#fb-sidebar').getByRole('button', { name: 'Get databases', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Import files', exact: true })).toBeEnabled();
  const cbv = { name: 'fixture.cbv', mimeType: 'application/octet-stream', buffer: await fs.readFile('tests/fixtures/fixture.cbv') };
  const epd = { name: 'position.epd', mimeType: 'text/plain', buffer: Buffer.from('4k3/8/8/8/8/8/8/4K3 w - - id "Mixed position"; bm Kf2;') };
  const pgn = { name: 'extra.pgn', mimeType: 'application/x-chess-pgn', buffer: Buffer.from('[White "Extra game"]\n1.d4 d5 *') };
  await page.locator('input[type=file]').first().setInputFiles([epd, cbv, pgn]);
  await expect(page.getByRole('status')).toContainText('3 games imported');
  for (const label of ['Browser, White', 'Extra game', 'Mixed position']) await expect(page.locator('.fb-game-table')).toContainText(label);
  await page.locator('input[type=file]').first().setInputFiles([cbv, { ...cbv, name: 'second.cbv' }]);
  await expect(page.getByRole('alert')).toContainText('Choose one ChessBase archive');
});
