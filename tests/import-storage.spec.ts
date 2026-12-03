import { test, expect } from "@playwright/test";
test("a browser storage failure reports saved progress and preserves the completed native batch", async ({ context, page }) => {
  await page.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (String(url).includes("database.worker")) {
          const module = new URL(String(url), location.href).href;
          const script = `
            const put = IDBObjectStore.prototype.put; let blocks = 0;
            IDBObjectStore.prototype.put = function(...args) {
              const request = put.apply(this, args);
              if (this.name === 'nativeBlocks' && ++blocks === 2) request.addEventListener('success', () => this.transaction.abort());
              return request;
            };
            const queued = []; self.onmessage = (event) => queued.push(event);
            import(${JSON.stringify(module)}).then(() => { for (const event of queued) self.onmessage(event); });
          `;
          url = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
        }
        super(url, options);
      }
    };
  });
  await page.goto("./"); await expect(page.locator(".fb-db.active")).toBeVisible();
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/"; const { DatabaseClient } = await import(base + "database.ts");
    const client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "Storage recovery" });
      const comment = "x".repeat(1024 * 1024), text = Array.from({ length: 8 }, (_, i) => `[White "Player ${i}"]\n1.e4 {${comment}} e5 *`).join("\n\n");
      let error = ""; try { await client.request("import", { db: lib.id, text, bulk: true, importWorkers: 1 }); } catch (e) { error = String(e); }
      const saved = await client.request("query", { db: lib.id, search: {}, limit: 50 });
      const first = await client.request("get", { id: saved.rows[0].id });
      localStorage.setItem("freebase.active", lib.id);
      return { error, count: saved.count, first: first.headers.White, hasMoves: first.pgn.trim().endsWith("e5 *") };
    } finally { client.close(); }
  });
  expect(result.count).toBe(3); expect(result.first).toBe("Player 0"); expect(result.hasMoves).toBe(true);
  expect(result.error).toContain("3 games were saved"); expect(result.error).toMatch(/abort/i);
  await page.reload(); await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(3);
  await page.getByLabel("Search games", { exact: true }).fill("Player 1");
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(1);
});
