import { test, expect } from "@playwright/test";
test("a board move made before database startup survives workspace initialization", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/src/database.worker.ts*", async (route) => { await gate; await route.continue(); });
  await page.goto("./");
  try {
    await expect(page.getByRole("button", { name: "Paste PGN", exact: true })).toBeDisabled();
    const board = await page.locator("cg-board").first().boundingBox();
    if (!board) throw new Error("Board missing");
    await page.mouse.click(board.x + board.width * 9 / 16, board.y + board.height * 13 / 16);
    await page.mouse.click(board.x + board.width * 9 / 16, board.y + board.height * 9 / 16);
    await expect(page.locator(".fb-navigation")).toContainText("e4");
  } finally { release(); }
  await expect(page.getByRole("button", { name: "Paste PGN", exact: true })).toBeEnabled();
  await expect(page.locator(".fb-navigation")).toContainText("e4");
  await expect(page.getByLabel("Game notation")).toContainText("e4");
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  await page.reload();
  await expect(page.locator(".fb-navigation")).toContainText("e4");
});
test("pasting waits for the initial database workspace", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/src/database.worker.ts*", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("./");
  try {
    await expect(page.getByRole("button", { name: "Paste PGN", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "New game", exact: true })).toBeDisabled();
  } finally { release(); }
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByLabel("PGN text").fill('[White "Startup paste"]\n1.e4 e5 *');
  await page.getByRole("button", { name: "Open as game", exact: true }).click();
  await expect(page.getByLabel("Game notation")).toContainText("e5");
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.locator(".fb-game-table tbody tr")).toContainText("Startup paste");
});
test("opening labels follow replay and only change saved game information on request", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByLabel("PGN text").fill('[White "Opening test"]\n[ECO "Z99"]\n[Opening "Imported name"]\n1.e4 e5 (1...c5) 2.Nf3 Nc6 3.Bb5 *');
  await page.getByRole("button", { name: "Open as game", exact: true }).click();
  const label = page.locator(".fb-opening-name"), notation = page.getByLabel("Game notation");
  await expect(label).toContainText("Ruy Lopez");
  await expect(page.locator(".fb-game .fb-section-head")).toContainText("Z99");
  await notation.getByRole("button", { name: "1... c5", exact: true }).click();
  await expect(label).toContainText("Sicilian");
  await label.getByRole("button", { name: "Use in game info", exact: true }).click();
  await expect(page.locator(".fb-game .fb-section-head")).toContainText("B20");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".fb-game .fb-section-head")).toContainText("Z99");
  await label.getByRole("button", { name: "Use in game info", exact: true }).click();
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  await page.reload();
  await expect(page.locator(".fb-game-table tbody tr")).toContainText("B20");
});
