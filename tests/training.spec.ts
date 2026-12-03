import { test, expect, type Page } from "@playwright/test";

async function openGame(page: Page, pgn = '[White "Practice White"]\n[Black "Practice Black"]\n1.e4 {Do not reveal this note} e5 (1...c5 2.Nf3 d6) 2.Nf3 Nc6 *') {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({ name: "practice.pgn", mimeType: "text/plain", buffer: Buffer.from(pgn) });
  await expect(page.getByRole("status")).toContainText("1 games imported");
  await page.getByRole("row", { name: "Open Practice White – Practice Black", exact: true }).click();
}
async function answer(page: Page, move: string) {
  const dialog = page.getByRole("dialog", { name: "training", exact: true });
  await dialog.getByLabel("Your move", { exact: true }).fill(move);
  await dialog.getByRole("button", { name: "Try move", exact: true }).click();
}

test("hidden-line practice accepts board and keyboard moves without changing the source", async ({ page }) => {
  await openGame(page);
  await page.getByRole("button", { name: "Practice game", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "training", exact: true });
  await expect(dialog).not.toContainText("Do not reveal this note");
  await expect(dialog.locator(".fb-training-score")).toContainText("0 of 2 decisions");
  await answer(page, "d4");
  await expect(dialog).toContainText("It may still be a good move");
  const bounds = (await dialog.locator(".fb-board").boundingBox())!;
  for (const [file, rank] of [[4, 6], [4, 4]]) await page.mouse.click(bounds.x + (file + .5) * bounds.width / 8, bounds.y + (rank + .5) * bounds.height / 8);
  await expect(dialog).toContainText("You found the saved move");
  await expect(dialog.locator(".fb-training-score")).toContainText("1 of 2 decisions · 0 on the first try");
  await dialog.getByRole("button", { name: "Next decision →", exact: true }).click();
  await answer(page, "Nf3");
  await expect(dialog.locator(".fb-training-score")).toContainText("2 of 2 decisions · 1 on the first try");
  await dialog.getByRole("button", { name: "Next decision →", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Practice complete" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Practice game", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Save game", exact: true })).toBeVisible();
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
  await expect(page.locator(".fb-notation")).toContainText("Do not reveal this note");
});

test("training follows the chosen variation, counts hints and restarts with either side", async ({ page }) => {
  await openGame(page);
  await page.locator(".fb-notation").getByRole("button", { name: "1... c5", exact: true }).click();
  await page.getByRole("button", { name: "Previous move", exact: true }).click();
  await page.getByRole("button", { name: "Practice game", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "training", exact: true });
  await expect(dialog.getByLabel("Practice side", { exact: true })).toHaveValue("b");
  await dialog.getByRole("button", { name: "Hint", exact: true }).click();
  await expect(dialog).toContainText("pawn on c7");
  await answer(page, "c5");
  await expect(dialog.locator(".fb-training-score")).toContainText("1 of 2 decisions · 0 on the first try");
  await dialog.getByRole("button", { name: "Next decision →", exact: true }).click();
  await dialog.getByRole("button", { name: "Reveal / skip", exact: true }).click();
  await expect(dialog).toContainText("Saved move revealed");
  await expect(dialog.locator(".fb-training-score")).toContainText("1 revealed");
  await dialog.getByRole("button", { name: "Restart practice", exact: true }).click();
  await expect(dialog.locator(".fb-training-score")).toContainText("0 of 2 decisions");
  await dialog.getByLabel("Practice side", { exact: true }).selectOption("both");
  await expect(dialog.locator(".fb-training-score")).toContainText("0 of 3 decisions");
  await dialog.getByLabel("Training start", { exact: true }).selectOption("root");
  await expect(dialog.locator(".fb-training-score")).toContainText("0 of 4 decisions");
});

test("real engine checks alternatives from the complete game history and streams evaluations", async ({ page }) => {
  await openGame(page);
  await page.getByRole("button", { name: "Practice game", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "training", exact: true });
  await answer(page, "d4");
  await dialog.getByRole("button", { name: "Check my move", exact: true }).click();
  await expect(dialog.getByRole("table", { name: "Training evaluations" }).locator("tr")).toHaveCount(3, { timeout: 30000 });
  await expect(dialog).toContainText("Stockfish 18 Lite · + White / − Black");
  await expect(dialog.getByRole("table")).toContainText("After your d4");
  await expect(dialog.getByRole("table")).toContainText("After the saved e4");
  await expect(dialog.getByRole("table").locator("tr").first().locator("td").first()).toHaveText(/[+-]\d+\.\d{2}/);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await answer(page, "e4");
  await expect(dialog.locator(".fb-training-score")).toContainText("0 on the first try");
});

test("training engine errors remain recoverable and modal keyboard focus stays contained", async ({ page }) => {
  await page.route("**/engines/stockfish-18-lite-single.wasm*", (route) => route.abort());
  await openGame(page);
  await page.getByRole("button", { name: "Practice game", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "training", exact: true });
  await answer(page, "d4");
  await dialog.getByRole("button", { name: "Check my move", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible({ timeout: 30000 });
  await expect(dialog.getByRole("button", { name: "Check my move", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Check my move", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Close dialog" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Check my move", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Practice game", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Next move", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("1. e4");
});

test("mobile practice supports underpromotion from a black-to-move study", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openGame(page, '[White "Practice White"]\n[Black "Practice Black"]\n[SetUp "1"]\n[FEN "7k/8/8/8/8/8/p7/7K b - - 0 38"]\n38...a1=N *');
  await page.getByRole("button", { name: "Practice game", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "training", exact: true });
  await expect(dialog.getByLabel("Practice side", { exact: true })).toHaveValue("b");
  await answer(page, "a1=N");
  await expect(dialog).toContainText("You found the saved move");
  await expect(dialog.locator(".fb-board piece.black.knight")).toHaveCount(1);
  await expect(dialog.locator(".fb-training-score")).toContainText("1 of 1 decisions · 1 on the first try");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await dialog.getByRole("button", { name: "Next decision →", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Practice complete" })).toBeVisible();
});
