import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";

async function open(page: Page, pgn = '[White "Source"]\n[Black "Opponent"]\n1.e4 e5 2.Nf3 *') {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({ name: "computer-practice.pgn", mimeType: "text/plain", buffer: Buffer.from(pgn) });
  await expect(page.getByRole("status")).toContainText("1 games imported");
  await page.getByRole("row", { name: "Open Source – Opponent", exact: true }).click();
  await page.getByRole("button", { name: "Practice options…", exact: true }).click();
  return page.getByRole("dialog", { name: "play", exact: true });
}

test("computer can play first, practice saves a separate game and leaves the source unchanged", async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByLabel("Your side", { exact: true }).selectOption("b");
  await dialog.getByLabel("Practice strength", { exact: true }).selectOption("20");
  await dialog.getByLabel("Use clocks", { exact: true }).uncheck();
  await dialog.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(dialog.getByLabel("Your move", { exact: true })).toBeEnabled({ timeout: 30000 });
  await expect(dialog.getByLabel("Practice moves").locator("span").filter({ hasText: /1\./ }).first()).toBeVisible();
  await dialog.getByLabel("Your move", { exact: true }).fill("c5");
  await dialog.getByRole("button", { name: "Play move", exact: true }).click();
  await expect(dialog.getByLabel("Practice moves")).toContainText("c5");
  await expect(dialog.getByLabel("Your move", { exact: true })).toBeEnabled({ timeout: 30000 });
  await dialog.getByRole("button", { name: "Pause game", exact: true }).click();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.getByRole("button", { name: "Save practice copy", exact: true }).click();
  await expect(dialog).toContainText("Saved a separate game");
  await expect(dialog.getByRole("button", { name: "Save practice copy", exact: true })).toBeDisabled();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download PGN", exact: true }).click();
  const pgn = await fs.readFile((await (await downloaded).path())!, "utf8");
  expect(pgn).toContain('[White "Stockfish 18 Lite"]');
  expect(pgn).toContain('[Black "You"]');
  expect(pgn).toContain('[TimeControl "-"]');
  expect(pgn).toContain("c5");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("row", { name: "Open Source – Opponent", exact: true })).toBeVisible();
  await expect(page.getByRole("row", { name: "Open Stockfish 18 Lite – You", exact: true })).toBeVisible();
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
  await expect(page.locator(".fb-notation")).toContainText("e5");
  await expect(page.locator(".fb-notation")).not.toContainText("c5");
});

test("clocks pause, add increment, end on flag and save move clock annotations", async ({ page }) => {
  await page.clock.install();
  const dialog = await open(page);
  await dialog.getByLabel("Minutes per side", { exact: true }).fill("0.1");
  await dialog.getByLabel("Increment (seconds)", { exact: true }).fill("2");
  await dialog.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(dialog.getByLabel("Your move", { exact: true })).toBeEnabled({ timeout: 30000 });
  await page.clock.fastForward(2000);
  await dialog.getByRole("button", { name: "Pause game", exact: true }).click();
  const paused = await dialog.getByLabel("White clock", { exact: true }).innerText();
  await page.clock.fastForward(60000);
  await expect(dialog.getByLabel("White clock", { exact: true })).toHaveText(paused);
  await dialog.getByRole("button", { name: "Resume game", exact: true }).click();
  await expect(dialog.getByLabel("Your move", { exact: true })).toBeEnabled({ timeout: 30000 });
  await dialog.getByLabel("Your move", { exact: true }).fill("e4");
  await dialog.getByRole("button", { name: "Play move", exact: true }).click();
  await expect(dialog.getByLabel("Your move", { exact: true })).toBeEnabled({ timeout: 30000 });
  expect(await dialog.getByLabel("White clock", { exact: true }).innerText()).not.toBe(paused);
  await page.clock.fastForward(15000);
  await expect(dialog.getByRole("status")).toContainText("White ran out of time");
  await expect(dialog.getByLabel("White clock", { exact: true })).toHaveText("0:00");
  await expect(dialog.getByLabel("Your move", { exact: true })).toBeDisabled();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download PGN", exact: true }).click();
  const pgn = await fs.readFile((await (await downloaded).path())!, "utf8");
  expect(pgn).toContain('[Result "0-1"]');
  expect(pgn).toContain('[Termination "time forfeit"]');
  expect(pgn).toContain('[TimeControl "6+2"]');
  expect(pgn).toContain("[%clk");
});

test("practice supports black endgame underpromotion and ends a draw on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = await open(page, '[White "Source"]\n[Black "Opponent"]\n[FEN "7k/8/8/8/8/8/p7/7K b - - 0 38"]\n*');
  await expect(dialog.getByLabel("Your side", { exact: true })).toHaveValue("b");
  await dialog.getByLabel("Use clocks", { exact: true }).uncheck();
  await dialog.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(dialog.getByLabel("Your move", { exact: true })).toBeEnabled({ timeout: 30000 });
  await dialog.getByLabel("Your move", { exact: true }).fill("a1=N");
  await dialog.getByRole("button", { name: "Play move", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Draw · insufficient material");
  await expect(dialog.locator(".fb-board piece.black.knight")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await dialog.getByRole("button", { name: "Save practice copy", exact: true }).click();
  await expect(dialog).toContainText("Saved a separate game");
});

test("engine loading failure can be retried without charging time or changing the source", async ({ page }) => {
  await page.route("**/engines/stockfish-18-lite-single.js*", (route) => route.abort());
  const dialog = await open(page);
  await dialog.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible({ timeout: 30000 });
  await expect(dialog.getByLabel("White clock", { exact: true })).toHaveText("5:00");
  await expect(dialog.getByRole("button", { name: "Resume game", exact: true })).toBeEnabled();
  await page.unroute("**/engines/stockfish-18-lite-single.js*");
  await dialog.getByRole("button", { name: "Resume game", exact: true }).click();
  await expect(dialog.getByLabel("Your move", { exact: true })).toBeEnabled({ timeout: 30000 });
  await dialog.getByRole("button", { name: "Resign", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("White resigned");
  await page.keyboard.press("Escape");
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
});
