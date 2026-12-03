import { test, expect, type Page } from "@playwright/test";
import { Chess } from "chess.js";
async function open(page: Page, pgn = '[White "Preview"]\n[Black "Reader"]\n1.e4 e5 (1...c5 2.Nf3 d6) 2.Nf3 Nc6 *') {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({ name: "previews.pgn", mimeType: "text/plain", buffer: Buffer.from(pgn) });
  await expect(page.getByRole("status")).toContainText("1 games imported");
  await page.getByRole("row", { name: "Open Preview – Reader", exact: true }).click();
}
test("notation previews a sideline without navigating and respects flip, keyboard replay and dismissal", async ({ page }) => {
  await open(page);
  const move = page.locator(".fb-notation").getByRole("button", { name: "d6", exact: true });
  const expected = new Chess(); for (const san of ["e4", "c5", "Nf3", "d6"]) expected.move(san);
  await move.hover();
  await expect(page.getByRole("tooltip")).toHaveAttribute("data-fen", expected.fen());
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.getByRole("button", { name: "Flip board", exact: true }).click();
  await move.hover();
  await expect(page.locator(".fb-preview-board")).toHaveClass(/orientation-black/);
  await move.click();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(page.locator(".fb-navigation")).toContainText("d6");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator('.fb-notation [aria-current="step"]')).toHaveAttribute("aria-label", "2. Nf3");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".fb-navigation")).toContainText("d6");
});

test("database and local-book candidates have previews and still play by click", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Database tree", exact: true }).click();
  const tree = page.locator(".fb-tree"), expected = new Chess(); expected.move("e4");
  await tree.getByRole("button", { name: "e4", exact: true }).hover();
  await expect(page.getByRole("tooltip")).toHaveAttribute("data-fen", expected.fen());
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
  await tree.getByRole("button", { name: "e4", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("1. e4");
  await page.getByRole("button", { name: "First move", exact: true }).click();
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  const bytes = Buffer.alloc(16); bytes.writeBigUInt64BE(0x463b96181691fc9cn); bytes.writeUInt16BE((12 << 6) | 28, 8); bytes.writeUInt16BE(10, 10);
  await page.getByLabel("Open Polyglot book").setInputFiles({ name: "preview.bin", mimeType: "application/octet-stream", buffer: bytes });
  const move = page.locator(".fb-book").getByRole("button", { name: "e4", exact: true });
  await move.hover();
  await expect(page.getByRole("tooltip")).toHaveAttribute("data-fen", expected.fen());
  await move.click();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(page.locator(".fb-navigation")).toContainText("1. e4");
});

test("a hypothetical null-move preview does not invent a square highlight", async ({ page }) => {
  await open(page, '[White "Preview"]\n[Black "Reader"]\n1.e4 -- 2.d4 *');
  await page.locator(".fb-notation").getByRole("button", { name: "--", exact: true }).hover();
  const preview = page.getByRole("tooltip");
  await expect(preview).toBeVisible();
  expect((await preview.getAttribute("data-fen"))!.split(" ")[1]).toBe("w");
  await expect(preview.locator("square.last-move")).toHaveCount(0);
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
});
