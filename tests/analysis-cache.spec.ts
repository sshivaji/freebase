import { test, expect } from "@playwright/test";

test("completed engine analysis survives reload, is reused without loading WASM, and can be refreshed or cleared", async ({ page }) => {
  await page.goto("./");
  const panel = page.getByRole("region", { name: "Primary engine", exact: true });
  const settings = async () => {
    await panel.getByRole("button", { name: "Settings", exact: true }).click();
    await panel.getByLabel("Depth", { exact: true }).fill("6");
  };
  await settings();
  await panel.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(panel).toContainText("Search complete");
  const first = (await panel.locator(".fb-pv").first().textContent())!;
  await expect.poll(() => page.evaluate(async () => {
    const opening = indexedDB.open("freebase-analysis", 1);
    const db = await new Promise<IDBDatabase>((resolve, reject) => { opening.onsuccess = () => resolve(opening.result); opening.onerror = () => reject(opening.error); });
    const n = await new Promise<number>((resolve) => { const r = db.transaction("positions").objectStore("positions").count(); r.onsuccess = () => resolve(r.result); }); db.close(); return n;
  })).toBe(1);
  await page.reload();
  await settings();
  await page.route("**/engines/stockfish-18-lite-single.js", (r) => r.abort());
  await panel.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(panel).toContainText("Search complete · saved");
  await expect(panel.locator(".fb-pv").first()).toHaveText(first);
  await panel.getByRole("button", { name: "Search again", exact: true }).click();
  await expect(panel.getByRole("alert")).toBeVisible(); // Refresh really attempts a new engine search.
  await page.unroute("**/engines/stockfish-18-lite-single.js");
  await panel.getByRole("button", { name: "Clear saved analysis", exact: true }).click();
  await expect(panel).toContainText("Saved engine analysis cleared");
  await panel.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(panel).toContainText("Search complete");
  await expect(panel).not.toContainText("Search complete · saved");
  await expect(panel.getByRole("alert")).toHaveCount(0);
});
