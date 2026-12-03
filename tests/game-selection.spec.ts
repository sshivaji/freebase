import { test, expect } from "@playwright/test";

for (const bulk of [false, true]) {
  test(`opening a game from any row cell reveals notation and replays (${bulk ? "native" : "row"} storage)`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await page.goto("./");
    await expect(page.getByRole("button", { name: "＋ Open database" })).toBeEnabled();
    await page.evaluate(async (bulk) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const lib = await client.request("create", { name: "Game selection" });
        await client.request("import", {
          db: lib.id, bulk,
          text: `[Event "Review A"]\n[White "Alpha"]\n[Black "Beta"]\n[Result "*"]\n\n1. e4 {${"A long annotation. ".repeat(300)}} e5 2. Nf3 (2. Bc4 Nc6) Nc6 *\n\n[Event "Review B"]\n[White "Gamma"]\n[Black "Delta"]\n[Result "1-0"]\n\n1. d4 d5 1-0`,
        });
        localStorage.setItem("freebase.active", lib.id);
      } finally { client.close(); }
    }, bulk);
    await page.reload();
    const rows = page.locator(".fb-game-table tbody tr");
    const notation = page.getByLabel("Game notation");
    await expect(rows).toHaveCount(2);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.locator(".fb-game .fb-section-head")).not.toBeInViewport();

    // A normal click on the event must work, with the moves initially offscreen.
    await rows.first().locator("td").nth(6).click();
    await expect(rows.first()).toHaveClass("current");
    await expect(notation.locator("button.fb-move")).toHaveCount(6);
    await expect(notation.getByRole("button", { name: "1. e4", exact: true })).toBeInViewport();
    await page.keyboard.press("ArrowRight");
    await expect(page.locator(".fb-navigation")).toContainText("1. e4");
    await page.keyboard.press("ArrowLeft");
    await expect(page.locator(".fb-navigation")).toContainText("Starting position");

    // Switching games must reset a notation panel scrolled into a long game.
    await page.getByRole("button", { name: "Last move", exact: true }).click();
    await expect(notation.getByRole("button", { name: "2... Nc6", exact: true })).toBeInViewport();
    expect(await notation.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await rows.nth(1).locator("td").nth(5).click();
    await expect(rows.nth(1)).toHaveClass("current");
    await expect(notation.locator("button.fb-move")).toHaveCount(2);
    await expect(notation.getByRole("button", { name: "1. d4", exact: true })).toBeInViewport();

    // Selecting games for copying must not also open them or move the page.
    await rows.first().getByRole("checkbox").check();
    await expect(rows.first().getByRole("checkbox")).toBeChecked();
    await expect(rows.nth(1)).toHaveClass("current");
    await expect(page.locator(".fb-games-head")).toContainText("1 selected");

    await rows.first().focus();
    await page.keyboard.press("Enter");
    await expect(rows.first()).toHaveClass("current");
    await expect(notation.getByRole("button", { name: "1. e4", exact: true })).toBeInViewport();
    await rows.nth(1).getByRole("button", { name: "Delta", exact: true }).click();
    await expect(rows.nth(1)).toHaveClass("current");
    for (const column of [2, 4, 7, 8]) {
      const row = rows.nth(column % 2);
      await row.locator("td").nth(column).click();
      await expect(row).toHaveClass("current");
      await expect(notation.locator("button.fb-move").first()).toBeInViewport();
    }

    // A position-filtered game opens at the match, not at the initial position.
    await rows.nth(1).locator("td").nth(6).click();
    await notation.getByRole("button", { name: "d5", exact: true }).click();
    await page.getByRole("button", { name: "This position", exact: true }).click();
    await expect(rows).toHaveCount(1);
    await rows.first().locator("td").nth(6).click();
    await expect(notation.locator('[aria-current="step"]')).toHaveText("d5");
    await expect(notation.locator('[aria-current="step"]')).toBeInViewport();
  });
}

test("a slow earlier game cannot replace the last game clicked", async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", (event) => {
          const state = window as any;
          if (state.holdNextGame && event.data.result?.pgn) {
            state.holdNextGame = false;
            event.stopImmediatePropagation();
            state.releaseGame = () => this.dispatchEvent(new MessageEvent("message", { data: event.data }));
          }
        });
      }
    };
  });
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database" })).toBeEnabled();
  await page.locator("input[type=file]").first().setInputFiles({
    name: "selection-race.pgn", mimeType: "application/x-chess-pgn",
    buffer: Buffer.from('[Event "First"]\n[White "Alpha"]\n[Black "Beta"]\n[Result "*"]\n\n1.e4 e5 *\n\n[Event "Second"]\n[White "Gamma"]\n[Black "Delta"]\n[Result "*"]\n\n1.d4 d5 *'),
  });
  await expect(page.getByRole("status")).toContainText("2 games imported");
  const rows = page.locator(".fb-game-table tbody tr");
  await expect(rows).toHaveCount(2);
  await page.evaluate(() => { (window as any).holdNextGame = true; });
  await rows.first().locator("td").nth(6).click();
  await expect(rows.first()).toHaveAttribute("aria-busy", "true");
  await expect(page.getByText("Opening game…", { exact: true })).toBeVisible();
  await page.waitForFunction(() => typeof (window as any).releaseGame === "function");
  await rows.nth(1).locator("td").nth(6).click();
  await expect(rows.nth(1)).toHaveClass("current");
  await page.evaluate(() => (window as any).releaseGame());
  await expect(page.getByLabel("Game notation")).toContainText("1. d4");
  await expect(rows.nth(1)).toHaveClass("current");
  await expect(page.getByText("Opening game…", { exact: true })).toHaveCount(0);
});
