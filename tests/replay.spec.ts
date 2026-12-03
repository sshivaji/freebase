import { test, expect, type Page } from "@playwright/test";

async function openFixture(page: Page, moves = '1.e4 {Main note} e5 (1...c5 2.Nf3 d6 3.d4) 2.Nf3 Nc6 3.Bb5 a6 *', headers = '') {
  await page.goto('./');
  await expect(page.getByRole('button', { name: '＋ Open database', exact: true })).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({ name: 'replay.pgn', mimeType: 'application/x-chess-pgn',
    buffer: Buffer.from(`[White "Replay"]\n[Black "Fixture"]\n${headers}\n${moves}`) });
  await expect(page.getByRole('status')).toContainText('1 games imported');
  await page.locator('.fb-game-table').getByRole('button', { name: 'Replay', exact: true }).click();
}

test('opt-in wheel replay follows a chosen branch, preserves ordinary scrolling elsewhere and survives reload', async ({ page }) => {
  await openFixture(page);
  const board = page.locator('.fb-board-column .fb-board');
  await board.dispatchEvent('wheel', { deltaY: 80 });
  await expect(page.locator('.fb-navigation')).toContainText('Starting position');
  await page.locator('.fb-toolbar summary').click();
  await page.getByLabel('Mouse wheel replays moves', { exact: true }).check();
  await page.locator('.fb-toolbar summary').click();
  await page.locator('.fb-notation').getByRole('button', { name: 'd6', exact: true }).click();
  await page.getByRole('button', { name: 'First move', exact: true }).click();
  await page.clock.install();
  await board.dispatchEvent('wheel', { deltaY: 80 });
  await expect(page.locator('.fb-navigation')).toContainText('1. e4');
  await page.clock.fastForward(160); await board.dispatchEvent('wheel', { deltaY: 80 });
  await expect(page.locator('.fb-navigation')).toContainText('1… c5');
  await page.clock.fastForward(160); await board.dispatchEvent('wheel', { deltaY: -80 });
  await expect(page.locator('.fb-navigation')).toContainText('1. e4');
  await page.locator('.fb-notation').dispatchEvent('wheel', { deltaY: 80 });
  await expect(page.locator('.fb-navigation')).toContainText('1. e4');
  await page.getByRole('button', { name: 'Edit info', exact: true }).click();
  await page.clock.fastForward(160); await board.dispatchEvent('wheel', { deltaY: 80 });
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(page.locator('.fb-navigation')).toContainText('1. e4');
  await page.reload();
  await page.locator('.fb-toolbar summary').click();
  await expect(page.getByLabel('Mouse wheel replays moves', { exact: true })).toBeChecked();
});

test('automatic replay follows the chosen branch, stops at the end and pauses for manual navigation or a dialog', async ({ page }) => {
  await openFixture(page);
  await page.locator('.fb-notation').getByRole('button', { name: 'd6', exact: true }).click();
  await page.getByRole('button', { name: 'First move', exact: true }).click();
  await page.locator('.fb-toolbar summary').click();
  await page.getByLabel('Replay interval').selectOption('0.5');
  await page.locator('.fb-toolbar summary').click();
  await page.clock.install();
  await page.getByRole('button', { name: 'Auto replay', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause replay', exact: true })).toBeVisible();
  for (const san of ['e4', 'c5', '♘f3', 'd6', 'd4']) {
    await page.clock.fastForward(550);
    await expect(page.locator('.fb-navigation')).toContainText(san);
  }
  await expect(page.getByRole('button', { name: 'Auto replay', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'First move', exact: true }).click();
  await page.getByRole('button', { name: 'Auto replay', exact: true }).click();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Auto replay', exact: true })).toBeEnabled();
  await page.clock.fastForward(5000);
  await expect(page.locator('.fb-navigation')).toContainText('1. e4');
  await page.getByRole('button', { name: 'Auto replay', exact: true }).click();
  await page.getByRole('button', { name: 'Edit info', exact: true }).click();
  await page.clock.fastForward(5000);
  await expect(page.locator('.fb-navigation')).toContainText('1. e4');
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Auto replay', exact: true })).toBeEnabled();
  await page.locator('.fb-toolbar summary').click();
  await expect(page.getByLabel('Replay interval')).toHaveValue('0.5');
});

test('column notation preserves annotations, branches, replay and the saved display preference', async ({ page }) => {
  await openFixture(page);
  const notation = page.locator('.fb-notation');
  await notation.getByRole('button', { name: 'Columns', exact: true }).click();
  const grid = notation.locator('.fb-notation-content');
  await expect(grid).toHaveClass(/is-columns/);
  await expect(notation).toContainText('Main note');
  const white = grid.locator(':scope > .fb-move-wrap').filter({ has: page.getByRole('button', { name: '2. Nf3', exact: true }) });
  const black = grid.locator(':scope > .fb-move-wrap').filter({ has: page.getByRole('button', { name: 'Nc6', exact: true }) });
  const a = (await white.boundingBox())!, b = (await black.boundingBox())!;
  expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  expect(b.x).toBeGreaterThan(a.x + a.width - 1);
  await notation.getByRole('button', { name: 'd6', exact: true }).click();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.fb-navigation')).toContainText('3. d4');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.reload();
  await expect(notation.getByRole('button', { name: 'Columns', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a Black-to-move root starts in the Black column, with correct move numbering', async ({ page }) => {
  await openFixture(page, '23...Kf7 24.Kf2 *', '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K3 b - - 0 23"]');
  const notation = page.locator('.fb-notation');
  await notation.getByRole('button', { name: 'Columns', exact: true }).click();
  const grid = notation.locator('.fb-notation-content');
  // Accessible labels include a space following the move number.
  await expect(notation.getByRole('button', { name: '23... Kf7', exact: true })).toBeVisible();
  const start = grid.locator(':scope > [data-turn="b"]');
  const end = grid.locator(':scope > [data-turn="w"]');
  const a = (await start.boundingBox())!, b = (await end.boundingBox())!;
  expect(a.x).toBeGreaterThan(b.x);
  expect(b.y).toBeGreaterThan(a.y);
  await notation.getByRole('button', { name: '24. Kf2', exact: true }).click();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.fb-navigation')).toContainText('23… ♔f7');
});

test('copy previous moves ends at the displayed branch and starting a study here is undoable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { document.documentElement.dataset.copied = text; } } });
  });
  await openFixture(page);
  await page.locator('.fb-notation').getByRole('button', { name: 'd6', exact: true }).click();
  await page.locator('.fb-toolbar summary').click();
  await page.getByRole('button', { name: 'Copy previous moves', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Copied moves through the displayed position as PGN');
  const copied = (await page.evaluate(() => document.documentElement.dataset.copied))!;
  expect(copied).toContain('c5');
  expect(copied).toContain('d6');
  expect(copied).not.toContain('3. d4');
  expect(copied).not.toContain('e5');
  expect(copied).toContain('Main note');
  await page.locator('.fb-annotation-tools summary').click();
  await page.getByRole('button', { name: 'Start game from this position', exact: true }).click();
  await expect(page.locator('.fb-navigation')).toContainText('Starting position');
  await expect(page.locator('.fb-notation .fb-move')).toHaveCount(1);
  await page.getByRole('button', { name: 'Next move', exact: true }).click();
  await expect(page.locator('.fb-navigation')).toContainText('3. d4');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.fb-notation').getByRole('button', { name: '1. e4', exact: true })).toBeVisible();
  await expect(page.locator('.fb-navigation')).toContainText('2… d6');
});
