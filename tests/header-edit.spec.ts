import { test, expect } from "@playwright/test";

for (const bulk of [false, true]) test(`${bulk ? "native" : "row"} header batches preserve games, search indexes, revisions and filtered membership`, async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(async (bulk) => {
    const base = "/freebase/src/", { DatabaseClient } = await import(base + "database.ts"), { parseGame } = await import(base + "model.ts");
    const client = new DatabaseClient(), other = new DatabaseClient();
    try {
      const library = await client.request("create", { name: "Header batches" });
      const text = '[Event "Old event"]\n[White "Alpha"]\n[Black "Beta"]\n[Date "2020.01.01"]\n[ECO "C20"]\n1.e4! {[%diagram] keep} e5 (1...c5 2.Nf3) *\n\n' +
        '[Event "Old event"]\n[White "Gamma"]\n[Black "Delta"]\n[Date "2024.01.01"]\n1.d4 d5 *\n\n' +
        '[Event "Other event"]\n[White "Epsilon"]\n[Black "Zeta"]\n1.c4 e5 *';
      await client.request("import", { db: library.id, text, bulk });
      const query = (search: any = {}, sort: any = undefined) => other.request("query", { db: library.id, search, sort, offset: 0, limit: 100 });
      const initial = await query(), first = await other.request("get", { id: initial.rows[0].id });
      const fen = parseGame(first.pgn).nodes.find((n: any) => n.san === "Nf3").fen;
      await query({ event: "Old event" }); // another reader has cached this selection
      const changed = await client.request("editHeaders", { db: library.id, search: { event: "Old event" }, change: { field: "Event", value: 'Renamed "event"' } });
      const old = await query({ event: "Old event" }), renamed = await query({ event: "Renamed" });
      const positions = await query({ position: fen });
      const current = await other.request("get", { id: first.id });
      let conflict = "";
      try { await other.request("save", { db: library.id, id: first.id, revision: first.revision, pgn: first.pgn }); }
      catch (e) { conflict = String(e); }
      const noChange = await client.request("editHeaders", { db: library.id, ids: [first.id], change: { field: "Event", value: 'Renamed "event"' } });
      const noChangeRecord = await other.request("get", { id: first.id });
      await client.request("editHeaders", { db: library.id, ids: [first.id, "foreign"], change: { field: "White", value: "New player" } });
      await client.request("editHeaders", { db: library.id, ids: [first.id], change: { field: "Date", value: "2026-10-13" } });
      await client.request("editHeaders", { db: library.id, search: { position: fen }, change: { field: "ECO", value: "" } });
      const name = await query({ headerText: "New player" }), sorted = await query({ event: "Renamed" }, { column: "date", direction: "desc" });
      const exported = await (await client.request("export", { db: library.id, ids: [first.id] })).text();
      const imported = await client.request("import", { db: library.id, text: exported, skipDuplicates: true });
      return { changed, old: old.count, renamed: renamed.count, positions: positions.count, conflict, noChange, sameRevision: current.revision === noChangeRecord.revision,
        newName: name.count, sorted: sorted.rows.map((r: any) => r.headers.White), exported, imported, movesBefore: parseGame(first.pgn).nodes.map((n: any) => n.uci), movesAfter: parseGame(exported).nodes.map((n: any) => n.uci) };
    } finally { client.close(); other.close(); }
  }, bulk);
  expect(result.changed).toEqual({ updated: 2, matched: 2, cancelled: false });
  expect(result.old).toBe(0); expect(result.renamed).toBe(2); expect(result.positions).toBe(1);
  expect(result.conflict).toContain("changed in another tab");
  expect(result.noChange.updated).toBe(0); expect(result.sameRevision).toBe(true);
  expect(result.newName).toBe(1); expect(result.sorted).toEqual(["New player", "Gamma"]);
  expect(result.movesAfter).toEqual(result.movesBefore);
  expect(result.exported).toContain("[%diagram] keep"); expect(result.exported).not.toContain("[ECO");
  expect(result.imported.imported).toBe(0);
});

test("header editing reviews filtered scope and refreshes a clean displayed game at the same move", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({ name: "headers.pgn", mimeType: "text/plain", buffer: Buffer.from('[Event "Study"]\n[White "Alpha"]\n[Black "Beta"]\n1.e4 e5 *\n\n[Event "Other"]\n[White "Gamma"]\n1.d4 *') });
  await expect(page.getByRole("status")).toContainText("2 games imported");
  await page.getByRole("row", { name: "Open Alpha – Beta", exact: true }).click();
  await page.getByRole("button", { name: "Next move", exact: true }).click();
  await page.getByLabel("Search games", { exact: true }).fill("Study");
  await expect(page.locator(".fb-games-head")).toContainText("1 of 2");
  await page.getByText("Database actions ▾", { exact: true }).click();
  await page.getByRole("button", { name: "Edit game headers…", exact: true }).click();
  await expect(page.getByLabel("Games to update", { exact: true })).toHaveValue("filter");
  await page.getByLabel("New value", { exact: true }).fill("Updated study");
  await page.getByRole("button", { name: "Update 1 game", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("1 game headers updated");
  await expect(page.locator(".fb-game")).toContainText("Updated study");
  await expect(page.locator(".fb-navigation")).toContainText("1. e4");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("stopping a row header job keeps completed batches and leaves later games untouched", async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/", { DatabaseClient } = await import(base + "database.ts"), client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "Cancel headers" });
      await client.request("import", { db: lib.id, text: Array.from({ length: 350 }, (_, i) => `[White "Player ${i}"]\n[Event "Before"]\n1.e4 e5 *`).join("\n\n") });
      const task = client.request("editHeaders", { db: lib.id, change: { field: "Event", value: "After" } }, () => task.cancel());
      const edit = await task;
      const changed = await client.request("query", { db: lib.id, search: { event: "After" }, offset: 0, limit: 400 });
      const unchanged = await client.request("query", { db: lib.id, search: { event: "Before" }, offset: 0, limit: 400 });
      return { edit, changed: changed.count, unchanged: unchanged.count };
    } finally { client.close(); }
  });
  expect(result.edit.cancelled).toBe(true); expect(result.edit.updated).toBeGreaterThan(0); expect(result.edit.updated).toBeLessThan(350);
  expect(result.changed).toBe(result.edit.updated); expect(result.changed + result.unchanged).toBe(350);
});

test("stopping native header editing commits only complete segments", async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/", { DatabaseClient } = await import(base + "database.ts"), client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "Cancel native headers" });
      const padding = "x".repeat(2100000);
      await client.request("import", { db: lib.id, bulk: true, text: Array.from({ length: 6 }, (_, i) => `[White "Player ${i}"]\n[Event "Before"]\n1.e4 {${padding}} e5 *`).join("\n\n") });
      const task = client.request("editHeaders", { db: lib.id, change: { field: "Event", value: "After" } }, () => task.cancel());
      const edit = await task;
      const changed = await client.request("query", { db: lib.id, search: { event: "After" }, offset: 0, limit: 10 });
      const unchanged = await client.request("query", { db: lib.id, search: { event: "Before" }, offset: 0, limit: 10 });
      return { edit, changed: changed.count, unchanged: unchanged.count };
    } finally { client.close(); }
  });
  expect(result.edit.cancelled).toBe(true); expect(result.edit.updated).toBeGreaterThan(0); expect(result.edit.updated).toBeLessThan(6);
  expect(result.changed).toBe(result.edit.updated); expect(result.changed + result.unchanged).toBe(6);
});

test("bulk metadata updates leave unsaved analysis intact and prevent stale replacement", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({ name: "dirty.pgn", mimeType: "text/plain", buffer: Buffer.from('[Event "Before"]\n[White "Alpha"]\n[Black "Beta"]\n1.e4 e5 *') });
  await expect(page.getByRole("status")).toContainText("1 games imported");
  await page.getByRole("row", { name: "Open Alpha – Beta", exact: true }).click();
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Unsaved analysis");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByText("Database actions ▾", { exact: true }).click();
  await page.getByRole("button", { name: "Edit game headers…", exact: true }).click();
  await page.getByLabel("New value", { exact: true }).fill("After");
  await page.getByRole("button", { name: "Update 1 game", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Your unsaved game stays unchanged");
  await expect(page.locator(".fb-notation")).toContainText("Unsaved analysis");
  await expect(page.locator(".fb-game-table")).toContainText("After");
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("alert")).toContainText("changed in another tab");
  await expect(page.locator(".fb-notation")).toContainText("Unsaved analysis");
});
