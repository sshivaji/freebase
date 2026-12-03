import { test, expect } from "@playwright/test";

for (const bulk of [false, true]) {
  test(`player/event search uses either color and combines filters (${bulk ? "native" : "row"} database)`, async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("button", { name: "＋ Open database" })).toBeEnabled();
    await page.evaluate(async (bulk) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const library = await client.request("create", { name: "Player search" });
        const games = Array.from({ length: 120 }, (_, i) => {
          const white = i < 60 ? "Shulman, Yuri" : i === 96 ? "Müller" : "Other player";
          const black = i < 30 || (i >= 60 && i < 90) ? "Shulman, Alex" : "Opponent";
          const event = i >= 90 && i < 95 ? "Shulman Memorial" : "Test event";
          return `[Event "${event}"]\n[White "${white}"]\n[Black "${black}"]\n[Round "${i}"]\n[Result "*"]\n1. e4 {${i === 95 ? "Shulman private-note" : "ordinary note"}} e5 *`;
        });
        await client.request("import", { db: library.id, text: games.join("\n\n"), bulk });
        localStorage.setItem("freebase.active", library.id);
      } finally {
        client.close();
      }
    }, bulk);
    await page.reload();
    const head = page.locator(".fb-games-head");
    const table = page.locator(".fb-game-table");
    const input = page.getByRole("textbox", { name: "Search games" });
    await expect(head).toContainText("120 of 120");
    await input.fill(" sHuLmAn ");
    await expect(head).toContainText("95 of 120");
    await expect(table.locator("tbody tr")).toHaveCount(50);
    // Matching both players must not duplicate a game; notes alone do not match.
    for (const row of await table.locator("tbody tr").allTextContents())
      expect(row).toContain("Shulman");
    await page.locator(".fb-pagination").getByRole("button", { name: "Next →" }).click();
    await expect(page.locator(".fb-pagination")).toContainText("51–95");
    await expect(table.locator("tbody tr")).toHaveCount(45);
    await table.locator("tbody tr").first().click();
    await expect(page.getByLabel("Game notation")).toContainText("e4");
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByLabel("white", { exact: true }).fill("Other");
    await expect(head).toContainText("35 of 120");
    await expect(page.locator(".fb-pagination")).toContainText("1–35");
    await page.getByRole("button", { name: "Clear filters ×" }).click();
    await input.fill("Memorial");
    await expect(head).toContainText("5 of 120");
    await input.fill("MÜLLER");
    await expect(head).toContainText("1 of 120");
    await expect(table.locator("tbody tr")).toContainText("Müller");
    await input.fill("not-a-player");
    await expect(head).toContainText("0 of 120");
    await expect(table).toContainText("No games match your filters");
    await input.fill("Shu");
    await expect(table).toHaveAttribute("aria-busy", "true");
    await input.fill("Opponent");
    await input.fill("Shulman");
    await expect(head).toContainText("95 of 120");
    await expect(table).toHaveAttribute("aria-busy", "false");
    await page.getByRole("button", { name: "Clear filters ×" }).click();
    await expect(head).toContainText("120 of 120");
  });
}

test("cancelled native text search leaves subsequent indexed searches usable", async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "Cancellation" });
      await client.request("import", {
        db: lib.id, bulk: true,
        text: Array.from({ length: 500 }, (_, i) => `[White "Shulman"]\n[Round "${i}"]\n1.e4 {${"annotation ".repeat(100)}} e5 *`).join("\n\n"),
      });
      const pending = client.request("query", { db: lib.id, search: { text: "missing" } });
      const cancelled = pending.then(() => "unexpected completion", (e: Error) => e.message);
      pending.cancel();
      const found = await client.request("query", { db: lib.id, search: { headerText: "Shulman" } });
      return { cancelled: await cancelled, count: found.count };
    } finally {
      client.close();
    }
  });
  expect(result).toEqual({ cancelled: "Search cancelled", count: 500 });
});
