import { test, expect, type Page } from "@playwright/test";

async function playSquares(page: Page, squares: string[]) {
  await page.locator(".fb-board").scrollIntoViewIfNeeded();
  const box = (await page.locator(".fb-board").boundingBox())!;
  for (const square of squares) {
    await page.mouse.click(
      box.x + (square.charCodeAt(0) - 97 + 0.5) * box.width / 8,
      box.y + (8.5 - Number(square[1])) * box.height / 8,
    );
  }
}

test("new board game saves, reopens and updates without appending duplicates", async ({ page }) => {
  // Capture clipboard writes inside this isolated page, without touching the user's clipboard.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (pgn: string) => { document.documentElement.dataset.copiedPgn = pgn; },
    }});
  });
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toContainText("My games");
  await page.getByRole("button", { name: "New game", exact: true }).click();
  await playSquares(page, ["e2", "e4"]);
  await expect(page.locator(".fb-navigation")).toContainText("1. e4");
  await playSquares(page, ["e7", "e5"]);
  await expect(page.locator(".fb-navigation")).toContainText("e5");
  await page.getByRole("button", { name: "Edit info", exact: true }).click();
  await page.getByLabel("White", { exact: true }).fill("New White");
  await page.getByLabel("Black", { exact: true }).fill("New Black");
  await page.getByLabel("Result", { exact: true }).fill("1/2-1/2");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  await expect(page.locator(".fb-games-head")).toContainText("1 of 1");
  await page.reload();
  await page.locator(".fb-game-table").getByRole("button", { name: "New White", exact: true }).click();
  await page.locator(".fb-notation").getByRole("button", { name: "e5", exact: true }).click();
  await playSquares(page, ["g1", "f3"]);
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  await page.reload();
  await expect(page.locator(".fb-games-head")).toContainText("1 of 1");
  await page.locator(".fb-game-table").getByRole("button", { name: "New White", exact: true }).click();
  await expect(page.locator(".fb-notation").getByRole("button", { name: "2. Nf3", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Copy game", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Copied game as PGN");
  const pgn = await page.evaluate(() => document.documentElement.dataset.copiedPgn);
  expect(pgn).toContain('[White "New White"]');
  expect(pgn).toContain('[Result "1/2-1/2"]');
  expect(pgn).toMatch(/1\. e4 (?:1\.\.\. )?e5 2\. Nf3/);
});

test("copy displayed game includes edits and variations despite another selected row and denied clipboard access", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async () => { throw new DOMException("Clipboard blocked", "NotAllowedError"); },
    }});
  });
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database" })).toBeEnabled();
  await page.locator("input[type=file]").first().setInputFiles({
    name: "clipboard.pgn", mimeType: "application/x-chess-pgn",
    buffer: Buffer.from('[White "Alpha"]\n[Black "Beta"]\n1. e4 {Original} e5 2. Nf3 (2. Bc4 $1 Nc6) Nc6 *\n\n[White "Gamma"]\n[Black "Delta"]\n1. d4 d5 *'),
  });
  await expect(page.getByRole("status")).toContainText("2 games imported");
  await page.locator(".fb-game-table").getByRole("button", { name: "Alpha", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Gamma – Delta" }).check();
  await page.locator(".fb-notation").getByRole("button", { name: "2. Nf3", exact: true }).click();
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await page.getByRole("textbox", { name: "Comment", exact: true }).fill("Unsaved note");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByRole("button", { name: "Copy game", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Copied game within Freebase");
  await page.getByRole("button", { name: "New database", exact: true }).click();
  await page.getByRole("textbox", { name: "Database name" }).fill("Copies");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.locator(".fb-db.active")).toContainText("Copies");
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByRole("button", { name: "Use copied game", exact: true }).click();
  const pgn = await page.getByRole("textbox", { name: "PGN text" }).inputValue();
  expect(pgn).toContain('[White "Alpha"]');
  expect(pgn).not.toContain("Gamma");
  expect(pgn).toContain("{Original}");
  expect(pgn).toContain("{Unsaved note}");
  expect(pgn).toMatch(/\(2\. Bc4 \$1 (?:2\.\.\. )?Nc6\)/);
  await page.getByRole("button", { name: "Open as game", exact: true }).click();
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  await page.reload();
  await expect(page.locator(".fb-db.active")).toContainText("Copies");
  await expect(page.locator(".fb-games-head")).toContainText("1 of 1");
  await page.locator(".fb-game-table").getByRole("button", { name: "Alpha", exact: true }).click();
  await expect(page.locator(".fb-notation")).toContainText("Unsaved note");
  await expect(page.locator(".fb-notation").getByRole("button", { name: "2. Bc4!", exact: true })).toBeVisible();
});

test("five selected games paste directly into another database and persist with annotations", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async () => { throw new DOMException("Clipboard blocked", "NotAllowedError"); },
    }});
  });
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database" })).toBeEnabled();
  await page.locator("input[type=file]").first().setInputFiles({
    name: "Source.pgn", mimeType: "application/x-chess-pgn",
    buffer: Buffer.from(Array.from({ length: 7 }, (_, i) =>
      `[White "Player ${i + 1}"]\n[Black "Opponent"]\n[Result "*"]\n1. e4 {Note ${i + 1}} e5 2. Nf3 (2. Bc4 $1 Nc6) Nc6 *\n\n`,
    ).join("")),
  });
  await expect(page.getByRole("status")).toContainText("7 games imported");
  // Keep an unselected game on the board: the batch must use the checked rows.
  await page.locator(".fb-game-table").getByRole("button", { name: "Player 7", exact: true }).click();
  const selected = [1, 2, 3, 5, 6];
  for (const n of selected)
    await page.getByRole("checkbox", { name: `Select Player ${n} – Opponent`, exact: true }).check();
  const transfers = page.getByRole("group", { name: "Copy and paste games", exact: true });
  await transfers.getByRole("button", { name: "Copy 5 games", exact: true }).click();
  await expect(transfers.getByRole("button", { name: "Paste 5 games", exact: true })).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1440, height: 1060 });
  await page.getByRole("button", { name: "New database", exact: true }).click();
  await page.getByRole("textbox", { name: "Database name" }).fill("Five games");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.locator(".fb-db.active")).toContainText("Five games");
  await expect(transfers).toContainText("into Five games");
  await transfers.getByRole("button", { name: "Paste 5 games", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("5 games imported");
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(5);
  // Pasting again must not create a second batch of the same games.
  await transfers.getByRole("button", { name: "Paste 5 games", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("0 games imported, 5 exact duplicates skipped");
  await page.reload();
  await expect(page.locator(".fb-db.active")).toContainText("Five games");
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(5);
  for (const n of selected) {
    await page.locator(".fb-game-table").getByRole("button", { name: `Player ${n}`, exact: true }).click();
    await expect(page.locator(".fb-notation")).toContainText(`Note ${n}`);
    await expect(page.locator(".fb-notation").getByRole("button", { name: "2. Bc4!", exact: true })).toBeVisible();
  }
  await expect(page.locator(".fb-game-table").getByRole("button", { name: "Player 4", exact: true })).toHaveCount(0);
  await expect(page.locator(".fb-game-table").getByRole("button", { name: "Player 7", exact: true })).toHaveCount(0);
  await page.locator(".fb-db").filter({ hasText: "Source" }).click();
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(7);
});
