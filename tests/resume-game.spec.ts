import { test, expect, type Page } from "@playwright/test";

const bookmarkKey = "freebase.resume-game.v1";
const games = '[White "Alpha"]\n[Black "One"]\n[Date "2020.01.01"]\n1.e4 e5 (1...c5 2.Nf3 d6) 2.Nf3 Nc6 *\n\n[White "Beta"]\n[Black "Two"]\n[Date "2021.01.01"]\n1.d4 d5 *\n\n[White "Gamma"]\n[Black "Three"]\n[Date "2022.01.01"]\n1.c4 e5 *';

test("development workers return complete JavaScript when revalidated on reload", async ({ request }) => {
  test.skip(process.env.FREEBASE_TEST_PREVIEW === "1", "Production uses hashed worker assets.");
  const url = "src/database.worker.ts?worker_file&type=module";
  const initial = await request.get(url);
  expect(initial.status()).toBe(200);
  const etag = initial.headers().etag;
  expect(etag).toBeTruthy();
  const reloaded = await request.get(url, { headers: { "If-None-Match": etag } });
  expect(reloaded.status()).toBe(200);
  expect(reloaded.headers()["content-type"]).toContain("javascript");
  expect(await reloaded.text()).toBe(await initial.text());
});

async function ready(page: Page) {
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
}
async function freshBoard(page: Page) {
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
  await expect(page.getByLabel("Game notation").locator(".fb-move")).toHaveCount(0);
}
async function importGames(page: Page, name: string, text = games) {
  await page.locator("input[type=file]").first().setInputFiles({ name, mimeType: "application/x-chess-pgn", buffer: Buffer.from(text) });
  await expect(page.locator(".fb-status")).toContainText("games imported");
}
async function open(page: Page, player: string) {
  const row = page.locator(".fb-game-table tbody tr").filter({ has: page.getByRole("button", { name: player, exact: true }) });
  await row.getByRole("button", { name: player, exact: true }).click();
  await expect(row).toHaveClass("current");
}

test("resume reopens the last saved game and variation after refresh and a new tab", async ({ page, context }) => {
  await page.goto("./");
  await ready(page);
  await importGames(page, "Earlier database.pgn", '[White "Earlier"]\n1.d4 d5 *');
  await open(page, "Earlier");
  await page.getByRole("button", { name: "Last move", exact: true }).click();
  await importGames(page, "Resume database.pgn");
  await open(page, "Alpha");
  await page.getByLabel("Game notation").getByRole("button", { name: "d6", exact: true }).click();
  await page.reload();
  await ready(page);
  await expect(page.locator(".fb-db.active")).toContainText("Resume database");
  await expect(page.locator(".fb-navigation")).toContainText("d6");
  await expect(page.locator(".fb-game-table tbody tr.current")).toContainText("Alpha");
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Save game/ })).toHaveText("Save game");
  await page.getByRole("button", { name: "First move", exact: true }).click();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("./");
  await ready(reopened);
  await reopened.getByRole("button", { name: "Next move", exact: true }).click();
  await reopened.getByRole("button", { name: "Next move", exact: true }).click();
  await expect(reopened.locator(".fb-navigation")).toContainText("c5");
});

test("resume starts fresh when the last game has been deleted", async ({ page }) => {
  await page.goto("./");
  await ready(page);
  await importGames(page, "Resume deletion.pgn");
  await open(page, "Alpha");
  await open(page, "Beta");
  const bookmark = await page.evaluate((key) => localStorage.getItem(key), bookmarkKey);
  await page.getByRole("checkbox", { name: "Select Beta – Two", exact: true }).check();
  await page.locator(".fb-games-head summary", { hasText: "Database actions" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Move selected games to Trash…", exact: true }).click();
  await expect(page.locator(".fb-game-table").getByRole("button", { name: "Beta", exact: true })).toHaveCount(0);
  // A stale bookmark can also remain after deletion in another tab.
  await page.evaluate(({ key, bookmark }) => localStorage.setItem(key, bookmark!), { key: bookmarkKey, bookmark });
  await page.reload();
  await ready(page);
  await expect(page.locator(".fb-game-table tbody tr.current")).toHaveCount(0);
  await freshBoard(page);
  await expect(page.locator(".fb-games-head")).toContainText("2 of 2");
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), bookmarkKey)).toBe(null);
});

test("resume starts fresh after the last database is deleted or a new board is opened", async ({ page }) => {
  await page.goto("./");
  await ready(page);
  await importGames(page, "Resume first.pgn", '[White "First"]\n1.e4 e5 *');
  await open(page, "First");
  await importGames(page, "Resume last.pgn", '[White "Last"]\n1.d4 d5 *');
  await open(page, "Last");
  const bookmark = await page.evaluate((key) => localStorage.getItem(key), bookmarkKey);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete database Resume last", exact: true }).click();
  await expect(page.locator(".fb-status")).toContainText("Deleted “Resume last”");
  await page.evaluate(({ key, bookmark }) => localStorage.setItem(key, bookmark!), { key: bookmarkKey, bookmark });
  await page.reload();
  await ready(page);
  await expect(page.locator(".fb-game-table tbody tr.current")).toHaveCount(0);
  await freshBoard(page);
  await page.locator(".fb-db").filter({ hasText: "Resume first" }).click();
  await open(page, "First");
  await page.getByRole("button", { name: "New game", exact: true }).click();
  await page.reload();
  await ready(page);
  await freshBoard(page);
});

test("resume leaves unsaved edits to the existing recovery prompt", async ({ page }) => {
  await page.goto("./");
  await ready(page);
  await importGames(page, "Resume drafts.pgn");
  await open(page, "Alpha");
  await page.getByRole("button", { name: "Last move", exact: true }).click();
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await page.getByLabel("Comment", { exact: true }).fill("Pending unsaved analysis");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Save game/ })).toHaveText("Save game •");
  await expect(page.locator(".fb-recovery-status")).toHaveText("Recovery copy saved");
  await page.reload();
  await ready(page);
  await expect(page.locator(".fb-navigation")).toContainText("♘c6");
  await expect(page.getByLabel("Game notation")).not.toContainText("Pending unsaved analysis");
  await expect(page.getByRole("button", { name: /^Save game/ })).toHaveText("Save game");
  await page.getByRole("button", { name: "Restore analysis", exact: true }).click();
  await expect(page.getByLabel("Game notation")).toContainText("Pending unsaved analysis");
});

function delayStartupGame(page: Page) {
  return page.addInitScript((key) => {
    const state = window as any;
    state.holdStartupGame = !!localStorage.getItem(key);
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", (event) => {
          if (state.holdStartupGame && event.data.result?.pgn) {
            state.holdStartupGame = false;
            event.stopImmediatePropagation();
            state.releaseStartupGame = () => this.dispatchEvent(new MessageEvent("message", { data: event.data }));
          }
        });
      }
    };
  }, bookmarkKey);
}

for (const action of ["search", "game selection", "comment edit", "save"] as const) test(`resume respects a ${action} made during a delayed startup`, async ({ page }) => {
  await delayStartupGame(page);
  await page.goto("./");
  await ready(page);
  await importGames(page, "Resume startup.pgn");
  await open(page, "Alpha");
  await page.reload();
  await page.waitForFunction(() => typeof (window as any).releaseStartupGame === "function");
  if (action === "search") {
    await page.getByRole("textbox", { name: "Search games", exact: true }).fill("Gamma");
  } else if (action === "game selection") {
    await open(page, "Gamma");
  } else if (action === "comment edit") {
    await page.getByRole("button", { name: "Add comment", exact: true }).click();
    await page.getByLabel("Comment", { exact: true }).fill("Comment entered during startup");
  } else {
    await page.getByRole("button", { name: /^Save game/ }).click();
    await expect(page.locator(".fb-status")).toContainText("Game saved");
  }
  await page.evaluate(() => (window as any).releaseStartupGame());
  if (action === "comment edit")
    await page.getByRole("button", { name: "Apply", exact: true }).click();
  await ready(page);
  if (action === "search") {
    await expect(page.getByRole("textbox", { name: "Search games", exact: true })).toHaveValue("Gamma");
    await expect(page.locator(".fb-games-head")).toContainText("1 of 3");
    await freshBoard(page);
    await open(page, "Gamma");
  } else if (action === "comment edit") {
    await freshBoard(page);
    await expect(page.getByLabel("Game notation")).toContainText("Comment entered during startup");
    await expect(page.getByRole("button", { name: /^Save game/ })).toHaveText("Save game •");
    return;
  } else if (action === "save") {
    await freshBoard(page);
    await expect(page.locator(".fb-games-head")).toContainText("4 of 4");
    await expect(page.locator(".fb-game-table tbody tr.current")).not.toContainText("Alpha");
    return;
  }
  await expect(page.locator(".fb-game-table tbody tr.current")).toContainText("Gamma");
  await expect(page.getByLabel("Game notation")).toContainText("1. c4");
});

test("resume resolves a changed saved variation to its nearest remaining position", async ({ page }) => {
  await page.goto("./");
  await ready(page);
  await importGames(page, "Resume changed.pgn");
  await open(page, "Alpha");
  await page.getByLabel("Game notation").getByRole("button", { name: "d6", exact: true }).click();
  await page.evaluate(async () => {
    const base = "/freebase/src/", { DatabaseClient } = await import(base + "database.ts");
    const db = new DatabaseClient();
    try {
      const library = (await db.request("libraries")).find((l: any) => l.name.startsWith("Resume changed"));
      const id = (await db.request("query", { db: library.id, search: { white: "Alpha", exactPlayers: true }, offset: 0, limit: 1 })).rows[0].id;
      const game = await db.request("get", { id });
      const changed = game.pgn.replace(/\(1\.\.\.\s*c5[^)]*\)/, "");
      if (changed.includes("c5")) throw Error("The test must remove the saved variation");
      await db.request("save", { db: library.id, id, revision: game.revision, pgn: changed });
    } finally { db.close(); }
  });
  await page.reload();
  await ready(page);
  await expect(page.locator(".fb-status")).toContainText("nearest remaining position");
  await expect(page.locator(".fb-navigation")).toContainText("e4");
  await expect(page.getByLabel("Game notation")).not.toContainText("c5");
});
