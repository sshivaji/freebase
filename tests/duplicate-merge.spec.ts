import { test, expect, type Page } from "@playwright/test";
import type { Progress } from "../src/database";
import { parseGame, serializeGame } from "../src/model";
import { Chess } from "chess.js";

const headers = '[White "Merge Alpha"]\n[Black "Merge Beta"]\n[Date "2026.10.13"]\n';
const first = headers + '[Event "Source A"]\n[Custom "Original extra tag"]\n\n{Root A} 1.e4 $1 {Note A} (1.d4 d5 {First variation}) e5 2.Nf3 Nc6 *';
const second = headers + '[Event "Source B"]\n[Annotator "Second annotator"]\n\n{Root B} 1.e4 $2 {Note B} e5 (1...c5 2.Nf3 {Second variation}) 2.Nf3 Nc6 *';
async function more(page: Page) {
  const menu = page.locator(".fb-toolbar details").filter({ has: page.locator("summary", { hasText: "More" }) });
  if (!(await menu.evaluate((element) => (element as HTMLDetailsElement).open))) await menu.locator("summary").click();
}

for (const bulk of [false, true]) {
  test(`duplicate merge preserves both trees and can be undone across reload (${bulk ? "native" : "row"})`, async ({ page }) => {
    await page.goto("./");
    const positions = [new Chess(), new Chess()];
    for (const san of ["d4", "d5"]) positions[0].move(san);
    for (const san of ["e4", "c5", "Nf3"]) positions[1].move(san);
    const merged = await page.evaluate(async ({ bulk, first, second, positions }) => {
      const base = "/freebase/src/"; const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient(), reader = new DatabaseClient();
      try {
        const library = await client.request("create", { name: "Merge recovery" });
        // Separate imports produce separate native segments: the merge must
        // atomically update both segments and publish one replacement game.
        await client.request("import", { db: library.id, text: first, bulk });
        await client.request("import", { db: library.id, text: second, bulk });
        await client.request("import", { db: library.id, text: '[White "Keeper"]\n\n1.c4 e5 *', bulk });
        const scan = await client.request("duplicateCandidates", { db: library.id });
        const preview = await client.request("previewDuplicateMerge", { db: library.id, members: scan.groups[0].members, baseId: scan.groups[0].members[0].id });
        const result = await client.request("mergeDuplicates", { db: library.id, members: preview.members, baseId: preview.baseId, headers: { Event: "Source B" } });
        const counts = [];
        for (const position of positions) counts.push((await reader.request("query", { db: library.id, search: { position }, offset: 0, limit: 10 })).count);
        return { db: library.id, preview, result, counts, trash: await reader.request("trash", { db: library.id }),
          scan: await reader.request("duplicateCandidates", { db: library.id }),
          count: (await reader.request("query", { db: library.id, offset: 0, limit: 10 })).count };
      } finally { client.close(); reader.close(); }
    }, { bulk, first, second, positions: positions.map((position) => position.fen()) });
    expect(merged.count).toBe(2); expect(merged.counts).toEqual([1, 1]); expect(merged.scan.groups).toHaveLength(0);
    expect(merged.result.originals).toBe(2); expect(merged.result.game.headers.Event).toBe("Source B");
    expect(merged.result.game.pgn).toContain("Root A\nRoot B"); expect(merged.result.game.pgn).toContain("Note A\nNote B");
    expect(merged.result.game.pgn).toContain("$1 $2"); expect(merged.result.game.pgn).toContain("First variation"); expect(merged.result.game.pgn).toContain("Second variation");
    expect(merged.trash.rows[0]).toMatchObject({ kind: "merge", count: 2 });
    await page.reload();
    const restored = await page.evaluate(async (merged) => {
      const base = "/freebase/src/"; const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        await client.request("restoreTrash", { db: merged.db, ids: [merged.trash.rows[0].id] });
        const originals = [];
        for (const member of merged.preview.members) originals.push(await client.request("get", { id: member.id }));
        return { originals, replacement: await client.request("get", { id: merged.result.game.id }),
          count: (await client.request("query", { db: merged.db, offset: 0, limit: 10 })).count,
          trash: await client.request("trash", { db: merged.db }) };
      } finally { client.close(); }
    }, merged);
    expect(restored.count).toBe(3); expect(restored.replacement).toBeUndefined(); expect(restored.trash.count).toBe(0);
    expect(restored.originals.map((game: any) => serializeGame(parseGame(game.pgn))).sort()).toEqual([first, second].map((pgn) => serializeGame(parseGame(pgn))).sort());
    for (const original of restored.originals) expect(original.revision).toBe(3);
  });

  test(`stale merge reviews and edited replacement games cannot overwrite newer work (${bulk ? "native" : "row"})`, async ({ page }) => {
    await page.goto("./");
    const result = await page.evaluate(async ({ bulk, first, second }) => {
      const base = "/freebase/src/"; const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient(), other = new DatabaseClient();
      try {
        const library = await client.request("create", { name: "Merge conflicts" });
        await client.request("import", { db: library.id, text: first + "\n\n" + second, bulk });
        const scan = await client.request("duplicateCandidates", { db: library.id });
        const args = { db: library.id, members: scan.groups[0].members, baseId: scan.groups[0].members[0].id };
        const original = await other.request("get", { id: args.baseId });
        await other.request("save", { db: library.id, id: original.id, revision: original.revision, pgn: original.pgn.replace("Note A", "Revised source note") });
        let stale = "";
        try { await client.request("mergeDuplicates", args); } catch (error) { stale = String(error); }
        const before = (await client.request("query", { db: library.id, offset: 0, limit: 10 })).count;
        const next = (await client.request("duplicateCandidates", { db: library.id })).groups[0];
        const merged = await client.request("mergeDuplicates", { db: library.id, members: next.members, baseId: next.members[0].id });
        const saved = await other.request("save", { db: library.id, id: merged.game.id, revision: merged.game.revision, pgn: merged.game.pgn.replace("e4", "e4 {Newest merged note}") });
        const trash = await client.request("trash", { db: library.id });
        let undo = "";
        try { await client.request("restoreTrash", { db: library.id, ids: [trash.rows[0].id] }); } catch (error) { undo = String(error); }
        const guarded = { count: (await client.request("query", { db: library.id, offset: 0, limit: 10 })).count, trash: (await client.request("trash", { db: library.id })).count };
        await client.request("restoreTrash", { db: library.id, ids: [trash.rows[0].id], keepReplacement: true });
        return { stale, before, undo, guarded, saved,
          current: await client.request("get", { id: saved.id }), count: (await client.request("query", { db: library.id, offset: 0, limit: 10 })).count };
      } finally { client.close(); other.close(); }
    }, { bulk, first, second });
    expect(result.stale).toContain("changed in another tab"); expect(result.before).toBe(2);
    expect(result.undo).toContain("merged game has changed"); expect(result.guarded).toEqual({ count: 1, trash: 1 });
    expect(result.count).toBe(3); expect(result.current.pgn).toBe(result.saved.pgn); expect(result.current.pgn).toContain("Newest merged note");
  });

  test(`failed duplicate merge storage retains every original and creates no replacement (${bulk ? "native" : "row"})`, async ({ page }) => {
    await page.route("**/src/database.worker.ts*", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: await response.text() + `\nconst actualAdd = IDBObjectStore.prototype.add;
IDBObjectStore.prototype.add = function(value, key) {
  if (this.name === "trash") throw new DOMException("Simulated merge storage failure", "QuotaExceededError");
  return actualAdd.call(this, value, key);
};` });
    });
    await page.goto("./");
    const result = await page.evaluate(async ({ bulk, first, second }) => {
      const base = "/freebase/src/"; const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const library = await client.request("create", { name: "Atomic duplicate merge" });
        await client.request("import", { db: library.id, text: first, bulk }); await client.request("import", { db: library.id, text: second, bulk });
        const group = (await client.request("duplicateCandidates", { db: library.id })).groups[0]; let error = "";
        try { await client.request("mergeDuplicates", { db: library.id, members: group.members, baseId: group.members[0].id }); } catch (e) { error = String(e); }
        const originals = [];
        for (const member of group.members) originals.push(await client.request("get", { id: member.id }));
        return { error, originals, count: (await client.request("query", { db: library.id, offset: 0, limit: 10 })).count, trash: await client.request("trash", { db: library.id }) };
      } finally { client.close(); }
    }, { bulk, first, second });
    expect(result.error).toContain("Simulated merge storage failure"); expect(result.count).toBe(2); expect(result.trash.count).toBe(0);
    for (const original of result.originals) expect(original.revision).toBe(1);
  });

  test(`duplicate scan respects position/pattern scopes, cancellation and reference protection (${bulk ? "native" : "row"})`, async ({ page }) => {
    await page.goto("./");
    const position = new Chess(); for (const san of ["d4", "d5"]) position.move(san);
    const result = await page.evaluate(async ({ bulk, first, second, position }) => {
      const base = "/freebase/src/"; const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const library = await client.request("create", { name: "Reference cleanup", readOnly: true });
        await client.request("import", { db: library.id, text: first + "\n\n" + second, bulk });
        const filtered = await client.request("duplicateCandidates", { db: library.id, search: { position } });
        const pattern = await client.request("duplicateCandidates", { db: library.id, search: { scout: '{"white-move":"d4"}' } });
        const group = (await client.request("duplicateCandidates", { db: library.id })).groups[0];
        const args = { db: library.id, members: group.members, baseId: group.members[0].id };
        let blocked = "";
        try { await client.request("mergeDuplicates", args); } catch (error) { blocked = String(error); }
        const unchanged = (await client.request("query", { db: library.id, offset: 0, limit: 10 })).count;
        await client.request("mergeDuplicates", { ...args, allowReferenceMaintenance: true });
        const big = await client.request("create", { name: "Cancelled duplicate scan" });
        await client.request("import", { db: big.id, bulk, text: Array.from({ length: 512 }, (_, index) => first.replace("Note A", `Note ${index}`)).join("\n\n") });
        const task = client.request("duplicateCandidates", { db: big.id }, (progress: Progress) => { if (progress.message.startsWith("Checking duplicate candidates")) task.cancel(); });
        const stopped = await task;
        return { filtered, pattern, blocked, unchanged, stopped,
          count: (await client.request("query", { db: big.id, offset: 0, limit: 10 })).count,
          trash: (await client.request("trash", { db: big.id })).count };
      } finally { client.close(); }
    }, { bulk, first, second, position: position.fen() });
    expect(result.filtered.scanned).toBe(1); expect(result.filtered.groups).toHaveLength(0);
    expect(result.pattern.scanned).toBe(0); expect(result.pattern.groups).toHaveLength(0);
    expect(result.blocked).toContain("reference database"); expect(result.unchanged).toBe(2);
    expect(result.stopped.cancelled).toBe(true); expect(result.count).toBe(512); expect(result.trash).toBe(0);
  });
}

test("duplicate review public workflow previews conflicts, merges annotations and undoes from Trash", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator("input[type=file]").first().setInputFiles({ name: "Duplicate public.pgn", mimeType: "application/x-chess-pgn", buffer: Buffer.from(first + "\n\n" + second) });
  await expect(page.getByRole("status")).toContainText("2 games imported");
  await more(page); await page.getByRole("button", { name: "Review duplicates…", exact: true }).click();
  await page.getByRole("button", { name: "Review merge…", exact: true }).click();
  await expect(page.getByLabel("Merged PGN preview", { exact: true })).toHaveValue(/Note A\nNote B/);
  await page.getByLabel("Merged Event", { exact: true }).selectOption("Source B");
  await expect(page.getByLabel("Merged PGN preview", { exact: true })).toHaveValue(/\[Event "Source B"\]/);
  await page.getByRole("button", { name: "Merge 2 copies", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Originals are in Trash");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect(page.locator(".fb-games-head")).toContainText("1 of 1");
  await page.getByRole("button", { name: "Merge Alpha", exact: true }).click();
  await expect(page.getByLabel("Game notation")).toContainText("First variation");
  await expect(page.getByLabel("Game notation")).toContainText("Second variation");
  await page.reload(); await more(page); await page.getByRole("button", { name: "Trash…", exact: true }).click();
  await page.getByRole("button", { name: "Undo merge", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Trash is empty");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect(page.locator(".fb-games-head")).toContainText("2 of 2");
});
