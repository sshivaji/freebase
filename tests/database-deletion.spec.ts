import { test, expect, type Page } from "@playwright/test";

async function confirmDelete(page: Page, name: string, accept: boolean) {
  const prompt = page.waitForEvent("dialog");
  const clicking = page.getByRole("button", {
    name: `Delete database ${name}`, exact: true,
  }).click();
  const dialog = await prompt;
  const message = dialog.message();
  if (accept) await dialog.accept();
  else await dialog.dismiss();
  await clicking;
  return message;
}

async function storedKeys(page: Page) {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("chesswizard-freebase");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    try {
      const stores = ["libraries", "games", "positionChunks", "nativeSegments", "nativeBlocks", "trash"];
      const tx = database.transaction(stores);
      return Object.fromEntries(await Promise.all(stores.map(async (name) => [
        name, await new Promise<IDBValidKey[]>((resolve, reject) => {
          const r = tx.objectStore(name).getAllKeys();
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        }),
      ]))) as Record<string, IDBValidKey[]>;
    } finally { database.close(); }
  });
}

for (const bulk of [false, true]) {
  test(`delete a ${bulk ? "native" : "row"} database, preserve another, and delete the last database`, async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("button", { name: "＋ Open database" })).toBeEnabled();
    const setup = await page.evaluate(async (bulk) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const keep = (await client.request("libraries"))[0];
        await client.request("rename", { db: keep.id, name: "Keep games" });
        const target = await client.request("create", { name: "Delete me" });
        const games = '[Event "First"]\n[White "Alpha"]\n[Black "Beta"]\n[Result "*"]\n\n1.e4 e5 2.Nf3 Nc6 *\n\n[Event "Second"]\n[White "Gamma"]\n[Black "Delta"]\n[Result "*"]\n\n1.d4 d5 *';
        await client.request("import", { db: keep.id, text: games, bulk: !bulk });
        await client.request("import", {
          db: target.id, bulk,
          text: games + '\n\n[Event "Third"]\n[White "Extra"]\n[Black "Game"]\n[Result "*"]\n\n1.c4 e5 *',
        });
        const rows = (await client.request("query", { db: target.id, search: {}, offset: 0, limit: 10 })).rows;
        // Native deletion must also release bytes belonging to inactive games.
        await client.request("deleteGames", { db: target.id, ids: [rows[2].id] });
        const keys = async (db: string) => {
          const connection = await new Promise<IDBDatabase>((resolve) => {
            const r = indexedDB.open("chesswizard-freebase");
            r.onsuccess = () => resolve(r.result);
          });
          try {
            const stores = ["games", "positionChunks", "nativeSegments", "trash"];
            const tx = connection.transaction(stores);
            const result = Object.fromEntries(await Promise.all(stores.map(async (name) => [
              name, await new Promise<IDBValidKey[]>((resolve) => {
                const r = tx.objectStore(name).index("db").getAllKeys(db);
                r.onsuccess = () => resolve(r.result);
              }),
            ])));
            return { ...result, libraries: [db], nativeBlocks: result.nativeSegments };
          } finally { connection.close(); }
        };
        localStorage.setItem("freebase.active", keep.id);
        return { target: target.id, keep: keep.id, game: rows[0].id, keepKeys: await keys(keep.id), targetKeys: await keys(target.id) };
      } finally { client.close(); }
    }, bulk);
    await page.reload();
    await expect(page.locator(".fb-db.active")).toContainText("Keep games");
    const first = page.locator(".fb-game-table tbody tr").first();
    await first.locator("td").nth(6).click();
    await expect(first).toHaveClass("current");
    await page.getByRole("button", { name: "Add comment", exact: true }).click();
    await page.getByRole("textbox", { name: "Comment", exact: true }).fill("Unsaved keeper annotation");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    const before = await storedKeys(page);

    // Warm a separate worker's cache before deletion through the actual UI.
    await page.evaluate(async ({ target, game }) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const client = (window as any).deletionReader = new DatabaseClient();
      await client.request("query", { db: target, search: {}, offset: 0, limit: 10 });
      await client.request("get", { id: game });
    }, setup);

    const cancelled = await confirmDelete(page, "Delete me", false);
    expect(cancelled).toContain("“Delete me” and its 2 saved games");
    expect(cancelled).toContain("original PGN and ChessBase files will not be deleted");
    expect(await storedKeys(page)).toEqual(before);
    await expect(page.locator(".fb-db")).toHaveCount(2);

    await confirmDelete(page, "Delete me", true);
    await expect(page.getByRole("status")).toContainText("Deleted “Delete me”");
    await expect(page.locator(".fb-db")).toHaveCount(1);
    await expect(page.locator(".fb-db.active")).toContainText("Keep games");
    await expect(page.locator(".fb-db.active")).toContainText("unsaved");
    await expect(page.getByLabel("Game notation")).toContainText("Unsaved keeper annotation");
    await expect(page.locator(".fb-games-head")).toContainText("2 of 2");
    const after = await storedKeys(page);
    for (const store of Object.keys(after)) {
      expect(after[store]).toEqual((setup.keepKeys as Record<string, IDBValidKey[]>)[store]);
      for (const removed of (setup.targetKeys as Record<string, IDBValidKey[]>)[store])
        expect(after[store]).not.toContain(removed);
    }
    const stale = await page.evaluate(async ({ target, game }) => {
      const client = (window as any).deletionReader;
      try {
        return {
          query: await client.request("query", { db: target, search: {}, offset: 0, limit: 10 }),
          game: await client.request("get", { id: game }),
        };
      } finally { client.close(); }
    }, setup);
    expect(stale.query).toMatchObject({ rows: [], count: 0 });
    expect(stale.game).toBeUndefined();

    const last = await confirmDelete(page, "Keep games", true);
    expect(last).toContain("Unsaved edits in this database will also be discarded");
    await expect(page.getByRole("status")).toContainText("Deleted “Keep games”");
    await expect(page.locator(".fb-db.active")).toContainText("My games");
    await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(0);
    await expect(page.getByLabel("Game notation")).toContainText("Play a move on the board");
    for (const [store, keys] of Object.entries(await storedKeys(page)))
      expect(keys).toHaveLength(store === "libraries" ? 1 : 0);
    await page.reload();
    await expect(page.locator(".fb-db")).toHaveCount(1);
    await expect(page.locator(".fb-db.active")).toContainText("My games");
    await expect(page.locator(".fb-games-head")).toContainText("0 of 0");
  });
}
