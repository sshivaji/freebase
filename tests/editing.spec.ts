import { test, expect, type Page } from "@playwright/test";

async function openStudy(page: Page) {
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toContainText("My games");
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByLabel("PGN text").fill('[White "Editor"]\n1.e4 {Original note} e5 (1...c5 2.Nf3 d6) 2.Nf3 Nc6 *');
  await page.getByRole("button", { name: "Open as game" }).click();
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
}
async function action(page: Page, name: string) {
  const menu = page.locator(".fb-annotation-tools details");
  if (!(await menu.getAttribute("open"))) {
    // Boolean attributes have an empty string when present.
    if (!(await menu.evaluate((e) => (e as HTMLDetailsElement).open)))
      await menu.locator("summary").click();
  }
  await menu.getByRole("button", { name, exact: true }).click();
  if (await menu.evaluate((e) => (e as HTMLDetailsElement).open)) await menu.locator("summary").click();
}

test("variation edits undo and redo through keyboard and survive save/reload", async ({ page }) => {
  await openStudy(page);
  const notation = page.getByLabel("Game notation");
  await notation.getByRole("button", { name: "1... c5", exact: true }).click();
  await action(page, "Delete this move and following");
  await expect(notation.getByRole("button", { name: "1... c5", exact: true })).toHaveCount(0);
  await expect(page.locator(".fb-navigation")).toContainText("e4");
  await page.keyboard.press("Control+z");
  await expect(notation.getByRole("button", { name: "1... c5", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Save game/ })).toHaveText("Save game");
  await page.keyboard.press("Control+Shift+z");
  await expect(notation.getByRole("button", { name: "1... c5", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await action(page, "Make main line");
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  // Undo after a save must preserve the database revision, so the next save replaces safely.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.keyboard.press("Control+s");
  await expect(page.getByRole("button", { name: /^Save game/ })).toHaveText("Save game");
  await page.reload();
  await page.locator(".fb-game-table").getByRole("button", { name: "Editor", exact: true }).click();
  await expect(notation).toContainText("Original note");
  await expect(notation.getByRole("button", { name: "1... c5", exact: true })).toBeVisible();
  await expect(page.locator(".fb-games-head")).toContainText("1 of 1");
});

test("merge preserves existing work, reports incompatible positions and permits undo", async ({ page }) => {
  await openStudy(page);
  const notation = page.getByLabel("Game notation");
  await action(page, "Merge PGN analysis…");
  await page.getByLabel("PGN text").fill('1.e4 {Another note} c6 2.d4 d5 *\n\n[White "Second source"]\n1.e4 e6 2.d4 d5 *');
  await page.getByRole("button", { name: "Merge analysis", exact: true }).click();
  await expect(notation).toContainText("Original note");
  await expect(notation).toContainText("Another note");
  await expect(notation.getByRole("button", { name: "1... c6", exact: true })).toBeVisible();
  await expect(notation.getByRole("button", { name: "1... e6", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(notation).not.toContainText("Another note");
  await expect(notation.getByRole("button", { name: "1... c6", exact: true })).toHaveCount(0);
  await expect(notation.getByRole("button", { name: "1... e6", exact: true })).toHaveCount(0);
  await action(page, "Merge PGN analysis…");
  await page.getByLabel("PGN text").fill('[FEN "7k/8/8/8/8/8/8/K7 w - - 0 1"]\n1.Kb1 *');
  await page.getByRole("button", { name: "Merge analysis", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("must start");
  await expect(notation).toContainText("Original note");
});

test("selected database games merge into the displayed study without changing their source records", async ({ page }) => {
  await openStudy(page);
  await page.locator("input[type=file]").first().setInputFiles({ name: "Merge sources.pgn", mimeType: "application/x-chess-pgn",
    buffer: Buffer.from('[White "French"]\n1.e4 e6 2.d4 d5 *\n\n[White "Caro"]\n1.e4 c6 2.d4 d5 *') });
  await expect(page.getByRole("status")).toContainText("2 games imported");
  await page.locator(".fb-game-table tbody tr").first().getByRole("button").first().click();
  await page.locator(".fb-game-table thead").getByRole("checkbox").check();
  const menu = page.locator("details").filter({ has: page.locator("summary", { hasText: "Database actions" }) });
  await menu.locator("summary").click();
  await menu.getByRole("button", { name: "Merge selected into this game", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Merged 2 selected");
  const notation = page.getByLabel("Game notation");
  await expect(notation.getByRole("button", { name: "e6", exact: true })).toBeVisible();
  await expect(notation.getByRole("button", { name: "1... c6", exact: true })).toBeVisible();
  await expect(page.locator(".fb-games-head")).toContainText("2 of 2");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(notation.getByRole("button", { name: "1... c6", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Save game/ })).toHaveText("Save game");
});

test("visual setup validates incomplete positions, castling rights and permits black-to-move replay", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toContainText("My games");
  await page.getByRole("button", { name: "Set position", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Clear board", exact: true }).click();
  await dialog.getByRole("button", { name: "Apply position" }).click();
  await expect(dialog.getByRole("alert")).toContainText("king");
  await dialog.getByRole("button", { name: "Place White king", exact: true }).click();
  await dialog.getByRole("button", { name: "h1: empty", exact: true }).click();
  await dialog.getByRole("button", { name: "Place Black king", exact: true }).click();
  await dialog.getByRole("button", { name: "h8: empty", exact: true }).click();
  await dialog.getByRole("button", { name: "Place Black pawn", exact: true }).click();
  await dialog.getByRole("button", { name: "a2: empty", exact: true }).click();
  await dialog.getByLabel("Side to move").selectOption("b");
  await dialog.getByLabel("Move number", { exact: true }).fill("83");
  await dialog.getByLabel("Black O-O", { exact: true }).check();
  await dialog.getByRole("button", { name: "Apply position" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Castling rights");
  await dialog.getByLabel("Black O-O", { exact: true }).uncheck();
  await page.screenshot({ path: "../var/freebase-tools/position-setup.png" });
  await dialog.getByRole("button", { name: "Apply position" }).click();
  await expect(page.locator(".fb-board")).toHaveAttribute("aria-label", "Chessboard, Black to move");
  await page.getByRole("button", { name: "Save game", exact: false }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  await page.reload();
  await page.locator(".fb-game-table tbody tr").first().getByRole("button").first().click();
  await expect(page.locator(".fb-board")).toHaveAttribute("aria-label", "Chessboard, Black to move");
});

test("PGN arrows follow their position, save/reload and undo; folded branches remain playable", async ({ page }) => {
  await openStudy(page);
  await action(page, "Merge PGN analysis…");
  await page.getByLabel("PGN text").fill('1.e4 {[%cal Gg1f3] [%csl Re5]} e5 *');
  await page.getByRole("button", { name: "Merge analysis", exact: true }).click();
  const notation = page.getByLabel("Game notation");
  await notation.getByRole("button", { name: "1. e4", exact: true }).click();
  await expect(page.locator(".cg-shapes line")).toHaveCount(1);
  await expect(page.locator(".cg-shapes circle")).toHaveCount(1);
  await page.getByRole("button", { name: "Next move", exact: true }).click();
  await expect(page.locator(".cg-shapes line")).toHaveCount(0);
  await page.getByRole("button", { name: "Previous move", exact: true }).click();
  await expect(page.locator(".cg-shapes line")).toHaveCount(1);
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  // openStudy's earlier save notice can still be visible during this save.
  // Wait for the edited game to become clean before reloading its database.
  await expect(page.getByRole("button", { name: /^Save game/ })).toHaveText("Save game");
  await page.reload();
  await page.locator(".fb-game-table").getByRole("button", { name: "Editor", exact: true }).click();
  await notation.getByRole("button", { name: "1. e4", exact: true }).click();
  await expect(page.locator(".cg-shapes line")).toHaveCount(1);
  await notation.getByRole("button", { name: "Hide variations" }).click();
  await expect(notation.getByRole("button", { name: "1... c5", exact: true })).toHaveCount(0);
  await page.locator(".fb-branches").getByRole("button", { name: "c5", exact: true }).click();
  await expect(notation.getByRole("button", { name: "1... c5", exact: true })).toBeVisible();
});
