import { test, expect } from "@playwright/test";

for (const bulk of [false, true]) test(`browse and export the exact filtered sort order (${bulk ? "native" : "row"})`, async ({ page }) => {
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toBeVisible();
  const evidence = await page.evaluate(async (bulk) => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const { splitGames, parseGame } = await import(base + "model.ts");
    const client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "Browsing" });
      const games = Array.from({ length: 120 }, (_, i) => `[White "${i % 4 ? "Shulman" : "Other"} ${i}"]\n[Black "Beta"]\n[Date "${1900 + i}.01.01"]\n1.e4 e5 *`);
      await client.request("import", { db: lib.id, text: games.slice(0, 60).join("\n\n"), bulk });
      await client.request("import", { db: lib.id, text: games.slice(60).join("\n\n") });
      const args = { db: lib.id, search: { headerText: "Shulman" }, sort: { column: "date", direction: "desc" } };
      const found = await client.request("query", { ...args, limit: 200 });
      const next = await client.request("navigate", { ...args, current: found.rows[49].id, direction: "next" });
      const previous = await client.request("navigate", { ...args, current: next.id, direction: "previous" });
      const first = await client.request("navigate", { ...args, current: found.rows[0].id, direction: "previous" });
      const random = await client.request("navigate", { ...args, direction: "random" });
      const jumped = await client.request("navigate", { ...args, index: 70 });
      const invalid = await client.request("navigate", { ...args, index: 0.5 });
      const text = await (await client.request("export", args)).text();
      const ids = [found.rows[70].id, found.rows[1].id, found.rows[25].id];
      const selected = await (await client.request("export", { ...args, ids })).text();
      localStorage.setItem("freebase.active", lib.id);
      return { rows: found.rows, next, previous, first, random, jumped, invalid,
        exported: splitGames(text).map((pgn: string) => parseGame(pgn).headers.White),
        selected: splitGames(selected).map((pgn: string) => parseGame(pgn).headers.White) };
    } finally { client.close(); }
  }, bulk);
  expect(evidence.next.id).toBe(evidence.rows[50].id);
  expect(evidence.previous.id).toBe(evidence.rows[49].id);
  expect(evidence.first.id).toBeNull();
  expect(evidence.rows.map((r: any) => r.id)).toContain(evidence.random.id);
  expect(evidence.jumped.id).toBe(evidence.rows[70].id);
  expect(evidence.invalid.id).toBeNull();
  expect(evidence.exported).toEqual(evidence.rows.map((r: any) => r.headers.White));
  expect(evidence.selected).toEqual([1, 25, 70].map((i) => evidence.rows[i].headers.White));
  await page.reload();
  await page.getByLabel("Search games", { exact: true }).fill("Shulman");
  await page.getByRole("button", { name: "Sort by Date", exact: true }).click();
  const rows = page.locator(".fb-game-table tbody tr");
  await expect(rows.first()).toContainText(evidence.rows[0].headers.White);
  await rows.nth(49).getByRole("button").first().click();
  await page.getByRole("button", { name: "Next game", exact: true }).click();
  await expect(page.locator(".fb-player").last()).toContainText(evidence.rows[50].headers.White);
  await expect(rows.first()).toContainText(evidence.rows[50].headers.White);
  await page.getByRole("button", { name: "Previous game", exact: true }).click();
  await expect(page.locator(".fb-player").last()).toContainText(evidence.rows[49].headers.White);
  await expect(rows.first()).toContainText(evidence.rows[0].headers.White);
  await page.getByLabel("Recent games", { exact: true }).selectOption(evidence.rows[50].id);
  await expect(page.locator(".fb-player").last()).toContainText(evidence.rows[50].headers.White);
  await page.locator(".fb-toolbar summary").click();
  await page.getByRole("button", { name: "Go to game number…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Game number", { exact: true }).fill("71");
  await dialog.getByRole("button", { name: "Open game", exact: true }).click();
  await expect(page.locator(".fb-player").last()).toContainText(evidence.rows[70].headers.White);
});
