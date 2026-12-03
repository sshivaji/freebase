import { test, expect } from "@playwright/test";

test("board and engine agree on repetition while a position-only study has a fresh history", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({ name: "repetition.pgn", mimeType: "text/plain", buffer: Buffer.from('[White "Repeater"]\n[Black "Opponent"]\n1.Nf3 Nf6 2.Ng1 Ng8 3.Nf3 Nf6 4.Ng1 Ng8 *') });
  await expect(page.getByRole("status")).toContainText("1 games imported");
  await page.getByRole("row", { name: "Open Repeater – Opponent", exact: true }).click();
  await page.getByRole("button", { name: "Last move", exact: true }).click();
  await expect(page.locator(".fb-player-bottom")).toContainText("Draw available · threefold repetition");
  await page.getByRole("button", { name: "Play from here", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("This practice position is finished");
  await expect(page.getByRole("button", { name: "End practice", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(page.locator(".fb-engine")).toContainText("+0.00");
  await page.getByRole("button", { name: "Previous move", exact: true }).click();
  await expect(page.locator(".fb-player-bottom")).toContainText("Black to move");
  await page.getByRole("button", { name: "Last move", exact: true }).click();
  await page.getByText("Edit moves ▾", { exact: true }).click();
  await page.getByRole("button", { name: "Start game from this position", exact: true }).click();
  await expect(page.locator(".fb-player-bottom")).toContainText("White to move");
  await expect(page.locator(".fb-player-bottom")).not.toContainText("Draw");
});
