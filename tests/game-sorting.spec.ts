import { test, expect } from "@playwright/test";

const games = Array.from({ length: 180 }, (_, i) => {
  const date = i === 146 ? "????.??.??" : i === 147 ? "2025.??.??" : i === 148 ? "2025.10.??" : i === 149 ? "2026.12.31"
    : i === 144 || i === 145 ? "2026.11.12"
    : `${1990 + (i * 37) % 31}.${String(1 + (i * 7) % 12).padStart(2, "0")}.${String(1 + (i * 11) % 28).padStart(2, "0")}`;
  const headers = {
    White: `${i < 150 && i % 2 === 0 ? "Shulman" : "Other"}, ${String(i).padStart(3, "0")}`,
    Black: `${i < 150 && i % 2 === 1 ? "Shulman" : "Opponent"}, ${String(i).padStart(3, "0")}`,
    WhiteElo: i === 149 ? "0" : ["900", "2700", "1200"][i % 3], BlackElo: String(2100 + i),
    Date: date, Event: `Event ${String(180 - i).padStart(3, "0")}`, ECO: i % 2 ? "B20" : "C20", Result: "*",
  };
  return { i, headers, pgn: Object.entries(headers).map(([k, v]) => `[${k} "${v}"]`).join("\n") + `\n1. ${i % 2 ? "d4 d5" : "e4 e5"} *` };
});
const chronological = (a: typeof games[number], b: typeof games[number]) => {
  const x = a.headers.Date.startsWith("????") ? null : Number(a.headers.Date.replaceAll("?", "0").replaceAll(".", ""));
  const y = b.headers.Date.startsWith("????") ? null : Number(b.headers.Date.replaceAll("?", "0").replaceAll(".", ""));
  return x === null || y === null ? (x === y ? a.i - b.i : x === null ? 1 : -1) : y - x || a.i - b.i;
};

for (const bulk of [false, true]) {
  test(`filtered column sorting is global and stable across pages (${bulk ? "native" : "row"})`, async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("button", { name: "＋ Open database" })).toBeEnabled();
    const id = await page.evaluate(async ({ bulk, games }) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const lib = await client.request("create", { name: "Sort games" });
        // Separate native segments, so sorting just one batch cannot pass.
        for (let i = 0; i < games.length; i += 60)
          await client.request("import", { db: lib.id, bulk, text: games.slice(i, i + 60).map(g => g.pgn).join("\n\n") });
        localStorage.setItem("freebase.active", lib.id);
        return lib.id;
      } finally { client.close(); }
    }, { bulk, games });
    await page.reload();
    await expect(page.locator(".fb-games-head")).toContainText("180 of 180");
    await page.getByLabel("Search games").fill("Shulman");
    await expect(page.locator(".fb-games-head")).toContainText("150 of 180");
    const table = page.locator(".fb-game-table");
    const date = table.getByRole("button", { name: "Sort by Date", exact: true });
    const ordered = games.slice(0, 150).sort(chronological);
    await date.click();
    await expect(date.locator("..")).toHaveAttribute("aria-sort", "descending");
    const actual: string[] = [];
    for (let n = 0; n < 3; n++) {
      await expect(table).toHaveAttribute("aria-busy", "false");
      await expect(table.locator("tbody tr").first()).toContainText(ordered[n * 50].headers.White);
      actual.push(...await table.locator("tbody tr td:nth-child(2)").allTextContents());
      if (n < 2) await page.locator(".fb-pagination").getByRole("button", { name: "Next →" }).click();
    }
    expect(actual).toEqual(ordered.map(g => g.headers.White));
    // Reverse from page three, resetting to page one and preserving the filter.
    await date.click();
    await expect(date.locator("..")).toHaveAttribute("aria-sort", "ascending");
    await expect(page.locator(".fb-pagination")).toContainText("1–50 of 150");
    await expect(table.locator("tbody tr td:nth-child(8)").first()).toHaveText("1990.01.01");
    await table.getByRole("button", { name: "Sort by White Elo", exact: true }).click();
    await expect(table).toHaveAttribute("aria-busy", "false");
    await expect(table.locator("tbody tr td:nth-child(3)").first()).toHaveText("2700");
    await table.getByRole("button", { name: "Sort by White Elo", exact: true }).click();
    await expect(table.locator("tbody tr td:nth-child(3)").first()).toHaveText("900");
    await table.getByRole("button", { name: "Sort by Event", exact: true }).click();
    await expect(table.locator("tbody tr td:nth-child(7)").first()).toHaveText("Event 031");
    await table.locator("tbody tr").first().click();
    await expect(page.getByLabel("Game notation")).toContainText("d4");
    // Warm sorted caches must follow edits/deletes made by a second worker.
    const updated = await page.evaluate(async (id) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const args = { db: id, search: { headerText: "Shulman" }, sort: { column: "date", direction: "desc" }, limit: 500 };
        const before = await client.request("query", args);
        const second = await client.request("get", { id: before.rows[1].id });
        await client.request("save", { db: id, id: second.id, revision: second.revision, pgn: second.pgn.replace(second.headers.Date, "2027.01.01") });
        await client.request("deleteGames", { db: id, ids: [before.rows[0].id] });
        return second.headers.White;
      } finally { client.close(); }
    }, id);
    await date.click();
    await expect(table.locator("tbody tr").first()).toContainText(updated);
    await expect(table.locator("tbody tr td:nth-child(8)").first()).toHaveText("2027.01.01");
    // Position filtering also composes with sorting (only the e4 games).
    await page.getByRole("button", { name: "Set position", exact: true }).click();
  await page.locator("summary", { hasText: "Paste FEN" }).click();
    await page.getByRole("textbox", { name: "FEN", exact: true }).fill("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
    await page.getByRole("button", { name: "Load FEN", exact: true }).click();
  await page.getByRole("button", { name: "Apply position", exact: true }).click();
    await page.getByRole("button", { name: "This position", exact: true }).click();
    await expect(table).toHaveAttribute("aria-busy", "false");
    for (const white of await table.locator("tbody tr td:nth-child(2)").allTextContents()) expect(white).toContain("Shulman");
  });
}
