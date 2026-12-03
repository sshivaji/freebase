import { test, expect, type Page } from "@playwright/test";
import { parseGame, serializeGame } from "../src/model";

const original = '[White "Trash Alpha"]\n[Black "Trash Beta"]\n[Date "2026.10.13"]\n[Annotator "Original annotator"]\n[ExtraTag "Keep metadata"]\n\n{Root note} 1.e4 {Unique recovery note} e5 2.Nf3 $1 (2.Bc4 Nc6 {Branch note}) Nc6 *';
const other = '[White "Keeper"]\n[Black "Other"]\n\n1.d4 d5 *';
async function openMenu(page: Page, selector: string, text: string) {
  const menu = page.locator(selector).filter({ has: page.locator("summary", { hasText: text }) });
  if (!(await menu.evaluate((element) => (element as HTMLDetailsElement).open))) await menu.locator("summary").click();
}

test("Trash public workflow restores an annotated game after reopening", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator("input[type=file]").first().setInputFiles({ name: "Trash public.pgn", mimeType: "application/x-chess-pgn", buffer: Buffer.from(original) });
  await expect(page.getByRole("status")).toContainText("1 games imported");
  await page.getByRole("checkbox", { name: "Select Trash Alpha – Trash Beta", exact: true }).check();
  await openMenu(page, ".fb-games-head details", "Database actions");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Move selected games to Trash…", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("1 games moved to Trash");
  await page.reload();
  await openMenu(page, ".fb-toolbar details", "More");
  await page.getByRole("button", { name: "Trash…", exact: true }).click();
  await page.getByRole("button", { name: "Restore game", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Trash is empty");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("button", { name: "Trash Alpha", exact: true }).click();
  await expect(page.getByLabel("Game notation")).toContainText("Branch note");
  await expect(page.getByLabel("Game notation")).toContainText("Unique recovery note");
});

for (const bulk of [false, true]) {
  test(`Trash preserves games across reload, restores indexes and rejects stale actions (${bulk ? "native" : "row"})`, async ({ page }) => {
    await page.goto("./");
    const setup = await page.evaluate(async ({ original, other, bulk }) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const { parseGame } = await import(base + "model.ts");
      const client = new DatabaseClient(), reader = new DatabaseClient();
      try {
        const lib = await client.request("create", { name: "Trash test" });
        await client.request("import", { db: lib.id, text: original + "\n\n" + other + '\n\n[Event "Rejected record"]\n\n1.e4 Qxg8 *', bulk });
        const rows = (await reader.request("query", { db: lib.id, search: {}, offset: 0, limit: 10 })).rows;
        const game = await client.request("get", { id: rows[0].id });
        const position = parseGame(original).nodes.find((node: any) => node.comment === "Branch note")!.fen;
        const removed = await client.request("deleteGames", { db: lib.id, ids: [game.id], revisions: { [game.id]: game.revision } });
        const trash = await reader.request("trash", { db: lib.id });
        return { db: lib.id, game, position, removed, trash,
          count: (await reader.request("query", { db: lib.id, search: {}, offset: 0, limit: 10 })).count,
          positions: (await reader.request("query", { db: lib.id, search: { position }, offset: 0, limit: 10 })).count,
          stats: await reader.request("stats", { db: lib.id }),
          exported: await (await reader.request("export", { db: lib.id })).text() };
      } finally { client.close(); reader.close(); }
    }, { original, other, bulk });
    expect(setup.removed).toBe(1); expect(setup.count).toBe(1); expect(setup.positions).toBe(0);
    expect(setup.stats.count).toBe(1); expect(setup.exported).not.toContain("Trash Alpha");
    expect(setup.trash.count).toBe(1); expect(setup.trash.rows[0]).not.toHaveProperty("games");
    await page.reload();
    const result = await page.evaluate(async (setup) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      const attempt = async (op: string, args: any) => { try { await client.request(op, args); return "UNEXPECTED SUCCESS"; } catch (error) { return String(error); } };
      try {
        const entries = await client.request("trash", { db: setup.db });
        await client.request("restoreTrash", { db: setup.db, ids: [entries.rows[0].id] });
        const restored = await client.request("get", { id: setup.game.id });
        const count = (await client.request("query", { db: setup.db, search: {}, offset: 0, limit: 10 })).count;
        const positions = (await client.request("query", { db: setup.db, search: { position: setup.position }, offset: 0, limit: 10 })).count;
        const staleSave = await attempt("save", { db: setup.db, id: restored.id, revision: setup.game.revision, pgn: "1.c4 e5 *" });
        const staleDelete = await attempt("deleteGames", { db: setup.db, ids: [restored.id], revisions: { [restored.id]: setup.game.revision } });
        await client.request("deleteGames", { db: setup.db, ids: [restored.id], revisions: { [restored.id]: restored.revision } });
        const staleRestore = await attempt("restoreTrash", { db: setup.db, ids: [entries.rows[0].id] });
        const next = await client.request("trash", { db: setup.db });
        await client.request("purgeTrash", { db: setup.db, ids: [next.rows[0].id] });
        const purgedRestore = await attempt("restoreTrash", { db: setup.db, ids: [next.rows[0].id] });
        const db = await new Promise<IDBDatabase>((resolve) => { const request = indexedDB.open("chesswizard-freebase"); request.onsuccess = () => resolve(request.result); });
        const blocks: any[] = await new Promise((resolve) => { const request = db.transaction("nativeBlocks").objectStore("nativeBlocks").getAll(); request.onsuccess = () => resolve(request.result); });
        db.close();
        const raw = await Promise.all(blocks.map(async (block) => block.pgn instanceof Blob ? block.pgn.text() : ""));
        return { restored, count, positions, staleSave, staleDelete, staleRestore, purgedRestore,
          trash: await client.request("trash", { db: setup.db }), raw: raw.join("\n"),
          final: await client.request("query", { db: setup.db, search: {}, offset: 0, limit: 10 }) };
      } finally { client.close(); }
    }, setup);
    expect(serializeGame(parseGame(result.restored.pgn))).toBe(serializeGame(parseGame(original)));
    expect(result.restored.id).toBe(setup.game.id); expect(result.restored.revision).toBeGreaterThan(setup.game.revision);
    expect(result.count).toBe(2); expect(result.positions).toBe(1);
    expect(result.staleSave).toContain("changed in another tab"); expect(result.staleDelete).toContain("changed in another tab");
    expect(result.staleRestore).toContain("Trash entry changed"); expect(result.purgedRestore).toContain("Trash entry changed");
    expect(result.trash.count).toBe(0); expect(result.final.count).toBe(1);
    expect(result.raw).not.toContain("Unique recovery note"); expect(result.final.rows[0].headers.White).toBe("Keeper");
  });

  test(`Trash UI supports restore, permanent-delete confirmation and persistence (${bulk ? "native" : "row"})`, async ({ page }) => {
    await page.goto("./");
    await page.evaluate(async ({ original, bulk }) => {
      const base = "/freebase/src/"; const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try { const library = await client.request("create", { name: "Trash UI" }); await client.request("import", { db: library.id, text: original, bulk }); localStorage.setItem("freebase.active", library.id); }
      finally { client.close(); }
    }, { original, bulk });
    await page.reload();
    await page.getByRole("checkbox", { name: "Select Trash Alpha – Trash Beta", exact: true }).check();
    await openMenu(page, ".fb-games-head details", "Database actions");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Move selected games to Trash…", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("1 games moved to Trash");
    await page.reload();
    await openMenu(page, ".fb-toolbar details", "More");
    await page.getByRole("button", { name: "Trash…", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("Trash Alpha");
    await page.getByRole("button", { name: "Restore game", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("Trash is empty");
    await page.getByRole("button", { name: "Close dialog", exact: true }).click();
    await expect(page.locator(".fb-games-head")).toContainText("1 of 1");
    await page.getByRole("checkbox", { name: "Select Trash Alpha – Trash Beta", exact: true }).check();
    await openMenu(page, ".fb-games-head details", "Database actions");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Move selected games to Trash…", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("1 games moved to Trash");
    await openMenu(page, ".fb-toolbar details", "More");
    await page.getByRole("button", { name: "Trash…", exact: true }).click();
    page.once("dialog", (dialog) => dialog.dismiss());
    await page.getByRole("button", { name: "Delete permanently…", exact: true }).click();
    await expect(page.getByRole("button", { name: "Restore game", exact: true })).toBeEnabled();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Delete permanently…", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("Trash is empty");
  });

  test(`Trash cancellation keeps completed batches and reference maintenance requires explicit scope (${bulk ? "native" : "row"})`, async ({ page }) => {
    // Hold at a real committed batch until the browser sends cancellation.
    // A fast worker can otherwise finish all 80 games before the tab receives
    // its first progress message; that does not test partial cancellation.
    await page.route("**/src/database.worker.ts*", async (route) => {
      const response = await route.fetch(), body = await response.text();
      const boundary = /(progress\(id, `Moved \$\{removed\.toLocaleString\(\)\} games to Trash`, removed, ids\.length\);)\s*await new Promise\(\(resolve\) => setTimeout\(resolve, 0\)\);/g;
      expect(body.match(boundary)).toHaveLength(1);
      await route.fulfill({ response, body: body.replace(boundary,
        "$1 while (!cancelled.has(id)) await new Promise(resolve => setTimeout(resolve, 20));") });
    });
    await page.goto("./");
    const result = await page.evaluate(async ({ bulk, original }) => {
      const base = "/freebase/src/"; const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const library = await client.request("create", { name: "Trash cancellation", readOnly: true });
        const text = Array.from({ length: 80 }, (_, i) => original.replace("Trash Alpha", `Player ${i}`)).join("\n\n");
        await client.request("import", { db: library.id, text, bulk });
        const ids = (await client.request("ids", { db: library.id })).map((game: any) => typeof game === "string" ? game : game.id);
        let blocked = "";
        try { await client.request("deleteGames", { db: library.id, ids }); } catch (error) { blocked = String(error); }
        const task = client.request("deleteGames", { db: library.id, ids, allowReferenceMaintenance: true }, () => task.cancel());
        const removed = await task;
        const trash = await client.request("trash", { db: library.id, limit: 50 });
        let blockedRestore = "";
        try { await client.request("restoreTrash", { db: library.id, ids: [trash.rows[0].id] }); } catch (error) { blockedRestore = String(error); }
        await client.request("restoreTrash", { db: library.id, ids: [trash.rows[0].id], allowReferenceMaintenance: true });
        return { blocked, blockedRestore, removed, trash: trash.count, count: (await client.request("query", { db: library.id, offset: 0, limit: 10 })).count };
      } finally { client.close(); }
    }, { bulk, original });
    expect(result.blocked).toContain("reference database"); expect(result.blockedRestore).toContain("reference database");
    expect(result.removed).toBe(25); expect(result.trash).toBe(25); expect(result.count).toBe(56);
  });

  test(`failed Trash storage leaves games and indexes unchanged (${bulk ? "native" : "row"})`, async ({ page }) => {
    await page.route("**/src/database.worker.ts*", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: await response.text() + `\nconst actualAdd = IDBObjectStore.prototype.add;
IDBObjectStore.prototype.add = function(value, key) {
  if (this.name === "trash") throw new DOMException("Simulated full storage", "QuotaExceededError");
  return actualAdd.call(this, value, key);
};` });
    });
    await page.goto("./");
    const result = await page.evaluate(async ({ bulk, original }) => {
      const base = "/freebase/src/"; const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const library = await client.request("create", { name: "Atomic Trash" });
        await client.request("import", { db: library.id, text: original, bulk });
        const row = (await client.request("query", { db: library.id, offset: 0, limit: 10 })).rows[0];
        let error = "";
        try { await client.request("deleteGames", { db: library.id, ids: [row.id] }); } catch (e) { error = String(e); }
        return { error, game: await client.request("get", { id: row.id }), trash: await client.request("trash", { db: library.id }),
          count: (await client.request("query", { db: library.id, offset: 0, limit: 10 })).count };
      } finally { client.close(); }
    }, { bulk, original });
    expect(result.error).toContain("Simulated full storage"); expect(result.count).toBe(1);
    expect(result.game.pgn).toContain("Unique recovery note"); expect(result.trash.count).toBe(0);
  });
}
