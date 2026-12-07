import { test, expect } from "@playwright/test";

const source = [
  '[White "Alpha"]\n[Black "One"]\n1.e4 (1.c4 e5) e5 2.Nf3 Nc6 *',
  '[White "Beta"]\n[Black "Two"]\n1.e4 c5 2.Nf3 d6 *',
  '[White "Gamma"]\n[Black "Three"]\n1.d4 d5 2.c4 e6 *',
].join("\n\n");

test("create, save, reopen, play and download a book without changing its source database", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator('#fb-sidebar .fb-saved-db[title="My games"]')).toBeVisible();
  await page.evaluate(async (text) => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const client = new DatabaseClient();
    try {
      const library = await client.request("create", { name: "Book sources" });
      await client.request("import", { db: library.id, text, bulk: true });
      localStorage.setItem("freebase.active", library.id);
    } finally { client.close(); }
  }, source);
  const openBook = async () => {
    await page.getByRole("button", { name: "Explore", exact: true }).click();
    await page.locator(".fb-inspector-source select").selectOption("book");
  };
  await page.reload();
  await openBook();
  const book = page.locator(".fb-book");
  await book.getByRole("button", { name: "Create book from games…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Book name").fill("My repertoire");
  await dialog.getByLabel("Moves from each starting position").fill("1");
  await dialog.getByRole("button", { name: "Build opening book", exact: true }).click();
  await expect(book.getByRole("combobox").locator("option:checked")).toHaveText("My repertoire.bin");
  const e4 = book.locator("tbody tr").filter({ has: page.getByRole("button", { name: "e4", exact: true }) });
  await expect(e4).toContainText("66.7%");
  await expect(e4.locator("td").nth(1)).toHaveText("2");
  await expect(book.getByRole("button", { name: "c4", exact: true })).toHaveCount(0);
  await e4.getByRole("button").click();
  await book.getByRole("button", { name: "e5", exact: true }).click();
  await expect(book).toContainText("This position has no entries");
  const downloaded = page.waitForEvent("download");
  await book.getByRole("button", { name: "Download book", exact: true }).click();
  expect((await downloaded).suggestedFilename()).toBe("My repertoire.bin");
  await page.reload();
  await openBook();
  await expect(book.getByRole("combobox").locator("option:checked")).toHaveText("My repertoire.bin");
  await expect(book.getByRole("button", { name: "e4", exact: true })).toBeVisible();
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(3);
  await book.getByRole("button", { name: "Create book from games…" }).click();
  await dialog.getByLabel("Book name").fill("With sidelines");
  await dialog.getByLabel("Include analysis variations").check();
  await dialog.getByRole("button", { name: "Build opening book", exact: true }).click();
  await expect(book.getByRole("combobox").locator("option:checked")).toHaveText("With sidelines.bin");
  await expect(book.getByRole("button", { name: "c4", exact: true })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await book.getByRole("button", { name: "Remove book", exact: true }).click();
  await expect(book.getByRole("combobox").locator('option:not([value="chessdb"])')).toHaveCount(2); // default and first local book
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(3);
});

test("book worker handles chunk boundaries, combines frequencies and cancels without saving", async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { buildBook } = await import(base + "book-builder.ts");
    const { lookupBook } = await import(base + "polyglot.ts");
    const { START } = await import(base + "model.ts");
    // Each record is >1 MiB; complete games straddle the 4 MiB reader window.
    const annotation = "a".repeat(1024 * 1024 + 73);
    const pgn = new Blob(Array.from({ length: 7 }, (_, i) => `[Event "Boundary ${i}"]\n1.e4 {${annotation}} e5 2.Nf3 *\n\n`));
    let updates = 0;
    const book = await buildBook(pgn, { moves: 1, minGames: 7, variations: false }, () => { updates++; });
    const moves = await lookupBook(new File([book.blob], "boundaries.bin"), START);
    const cancelled = buildBook(pgn, { moves: 20, minGames: 1, variations: true });
    cancelled.cancel();
    let error = "";
    try { await cancelled; } catch (e) { error = String(e); }
    return { games: book.games, rejected: book.rejected, moves, updates, error };
  });
  expect(result.games).toBe(7);
  expect(result.rejected).toBe(0);
  expect(result.moves.map((m: { san: string; weight: number }) => [m.san, m.weight])).toEqual([["e4", 7]]);
  expect(result.updates).toBeGreaterThan(2);
  expect(result.error).toContain("stopped");
});
