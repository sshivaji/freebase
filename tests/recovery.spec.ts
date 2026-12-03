import { test, expect, type Page } from "@playwright/test";
async function unsavedNote(page: Page) {
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toContainText("My games");
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByLabel("PGN text").fill('[White "Recovery"]\n1.e4 e5 2.Nf3 *');
  await page.getByRole("button", { name: "Open as game" }).click();
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  await page.getByLabel("Game notation").getByRole("button", { name: "2. Nf3", exact: true }).click();
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await page.getByLabel("Comment", { exact: true }).fill("Unfinished analysis I must keep");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.locator(".fb-recovery-status")).toHaveText("Recovery copy saved");
  // The acknowledgement must refer to the new annotation, not an older queued
  // recovery write from opening the PGN. Check durable data before reloading.
  await expect.poll(async () => page.evaluate(async () => {
    const base = "/freebase/src/", { listDrafts } = await import(base + "drafts.ts");
    return (await listDrafts()).some((draft: any) => draft.pgn.includes("Unfinished analysis I must keep"));
  })).toBe(true);
}
test("unsaved annotations recover at the selected move without altering the saved game", async ({ page }) => {
  await unsavedNote(page);
  await page.reload();
  await expect(page.getByRole("button", { name: "Restore analysis" })).toBeVisible();
  await page.getByRole("button", { name: "Restore analysis" }).click();
  await expect(page.getByLabel("Game notation")).toContainText("Unfinished analysis");
  await expect(page.locator(".fb-navigation")).toContainText("2. ♘f3");
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  // Recovery deletion is asynchronous; wait for storage rather than a fixed sleep.
  await expect.poll(async () => page.evaluate(async () => {
    const base = "/freebase/src/";
    const { listDrafts } = await import(base + "drafts.ts");
    return (await listDrafts()).length;
  })).toBe(0);
  await page.reload();
  await page.locator(".fb-game-table").getByRole("button", { name: "Recovery", exact: true }).click();
  await expect(page.getByLabel("Game notation")).toContainText("Unfinished analysis");
  await expect(page.locator(".fb-games-head")).toContainText("1 of 1");
});

test("recovering an old revision creates a copy and keeps the newer saved game", async ({ page }) => {
  await unsavedNote(page);
  await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const db = new DatabaseClient();
    try {
      const library = (await db.request("libraries"))[0];
      const id = (await db.request("ids", { db: library.id }))[0];
      const g = await db.request("get", { id });
      await db.request("save", { db: library.id, id, revision: g.revision, pgn: g.pgn.replace('"Recovery"', '"Newer saved version"') });
    } finally { db.close(); }
  });
  await page.reload();
  await page.getByRole("button", { name: "Restore analysis" }).click();
  await expect(page.getByRole("status")).toContainText("Recovered as a new game");
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.locator(".fb-games-head")).toContainText("2 of 2");
  await expect(page.locator(".fb-game-table")).toContainText("Newer saved version");
  await expect(page.locator(".fb-game-table")).toContainText("Recovery");
});
