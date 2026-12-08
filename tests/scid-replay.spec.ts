import { expect, test } from "@playwright/test";

test("opens games from an existing SCID database in preview and on the board", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "New game", exact: true })).toBeEnabled();
  await page.evaluate(async () => {
    // Two annotated games encoded with the SCID5 codec. The legacy importer
    // kept headers in the segment and the original files in a separate block.
    const blob = (data: string) => new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))]);
    const id = "saved-scid", segment = "first-batch", source = `scid-source:${id}`;
    const files = {
      id: source, version: 5,
      index: blob("AAAAEAEAAAAAAAAAAAAAAAAAAACQ0A8AAAAAAAAAAAEAAA4AAAAAAKiGatXcZgEEs8QAAAAAAAABAAAAAAAAEAAAAAAAAAAAAQAAAJHQDwAAAAAAAAAAAQCABQAcAAAAqIZqHZecAwTE0wAAAAAAAA=="),
      names: blob("mQFTQ0lEIHJlcGxheSBmaXh0dXJlCj8LMRhBZGEoQm9yaXMLMg=="),
      games: blob("AADPwQy/vw9UaGUgRnJlbmNoIERlZmVuY2UuAAAAv7+vDWdhDsEP"),
    };
    const columns = Object.fromEntries(Object.entries({
      White: ["Ada", "Boris"], Black: ["Boris", "Ada"], Event: ["SCID replay fixture", "SCID replay fixture"],
      ECO: ["C01", "D06"], Date: ["2024.04.16", "2024.04.17"], Result: ["1-0", "1/2-1/2"],
    }).map(([field, values]) => [field, { values, codes: [0, 1] }]));
    const catalog = await new Response(new Blob([JSON.stringify({
      columns, offsets: [0, 28], lengths: [28, 11], plies: [4, 6], hashes: ["scid:0", "scid:1"], annotated: [1, 1],
    })]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("chesswizard-freebase");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const tx = db.transaction(["libraries", "nativeSegments", "nativeBlocks"], "readwrite");
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      tx.objectStore("libraries").add({ id, name: "Existing SCID collection", created: Date.now(), count: 2,
        nextOrder: 2, generation: 1, readOnly: true, storage: "native-v1",
        scid: { source, version: 5, complete: true, games: 2, processed: 2, deleted: 0, rejected: 0 } });
      tx.objectStore("nativeSegments").add({ id: segment, db: id, version: 1, start: 0, count: 2,
        active: new Uint8Array([1, 1]), revisions: new Uint32Array([1, 1]), orders: new Float64Array([0, 1]),
        filter: new Blob(), scid: { source, first: 0 }, indexReady: false });
      tx.objectStore("nativeBlocks").add({ id: segment, version: 1, pgn: new Blob(), index: new Blob(), catalog });
      tx.objectStore("nativeBlocks").add(files);
      await done;
    } finally { db.close(); }
  });
  await page.reload();
  await page.locator("#fb-sidebar").getByRole("button", { name: /Existing SCID collection/ }).click();
  await page.getByRole("row", { name: "Open Ada – Boris", exact: true }).click();
  await expect(page.locator(".fb-board-column")).toContainText("Ada");
  await expect(page.getByLabel("Game notation")).toContainText("The French Defence.");
  await page.getByRole("button", { name: "Next move", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("e4");
  await page.reload();
  await expect(page.locator(".fb-navigation")).toContainText("e4");

  await page.locator("#fb-sidebar").getByRole("button", { name: /Existing SCID collection/ }).click();
  await page.getByRole("row", { name: "Open Boris – Ada", exact: true }).getByRole("button", { name: /Preview/ }).click();
  const preview = page.getByRole("complementary", { name: "Game preview" });
  await preview.getByRole("button", { name: "Next move in preview", exact: true }).click();
  await preview.getByRole("button", { name: "Open on board" }).click();
  await expect(page.locator(".fb-board-column .fb-navigation")).toContainText("d4");
  await expect(page.locator(".fb-study").getByLabel("Game notation").getByRole("button", { name: "2. Nf3", exact: true })).toBeVisible();
});
