import { test, expect, type Page } from "@playwright/test";
const rootGames = "3,140,069";
const cachedFiles = (page: Page) => page.evaluate(async () => {
  const base = "/freebase/src/", { bookCache } = await import(base + "book-cache.ts");
  return (await (await bookCache())?.keys())?.length || 0;
});
const book = (page: Page) => page.locator(".fb-book");
async function open(page: Page) {
  await page.goto("./");
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  await expect(book(page).getByRole("button", { name: "e4", exact: true })).toBeVisible();
}

test("one automatic background download supplies every position with White-perspective results", async ({ page }) => {
  const requests: string[] = [], external: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/books/")) { requests.push(r.url()); expect(r.headers().range).toBeUndefined(); }
    if (/^https?:/.test(r.url()) && !r.url().startsWith("http://127.0.0.1:")) external.push(r.url());
  });
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  // No click required: the default Engine tab stays open while the book downloads.
  await expect.poll(() => requests.filter((url) => url.endsWith("millionbase.book")).length).toBe(1);
  await expect.poll(() => cachedFiles(page)).toBe(2);
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  const panel = book(page);
  await expect(panel).toContainText(`${rootGames} games with book continuations`);
  await expect(panel.getByRole("combobox", { name: "Opening book source" })).toHaveValue("millionbase");
  const e4 = panel.locator("tr").filter({ has: page.getByRole("button", { name: "e4", exact: true }) });
  await expect(e4).toContainText("1,479,749");
  await expect(e4).toContainText("53.0%");
  await e4.getByRole("button").click();
  await expect(page.locator(".fb-navigation")).toContainText("1. e4");
  const c5 = panel.locator("tr").filter({ has: page.getByRole("button", { name: "c5", exact: true }) });
  await expect(c5).toContainText("639,020");
  await expect(c5).toContainText("51.1%");
  await expect(c5.locator(".fb-wdl")).toHaveAttribute("aria-label", "245,314 White wins, 162,968 draws, 230,738 Black wins");
  await c5.getByRole("button").click();
  await expect(panel.getByRole("button", { name: "Nf3", exact: true })).toBeVisible();
  expect(requests).toHaveLength(2); // One manifest, one complete book; no per-position requests.
  expect(external).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("cached book survives reload and unseen positions work offline without any book requests", async ({ page }) => {
  await open(page);
  const requests: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/books/")) requests.push(r.url()); });
  // Allow the app itself to reload but make network book access impossible.
  await page.route("**/books/**", (route) => route.abort("internetdisconnected"));
  await page.reload();
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  await expect(book(page)).toContainText(`${rootGames} games with book continuations`);
  // Block network access without Playwright WebKit's setOffline(), which also
  // makes a completely local Blob.arrayBuffer() fail with NotReadableError.
  await page.route(/^https?:/, (route) => route.abort("internetdisconnected"));
  await book(page).getByRole("button", { name: "e4", exact: true }).click();
  await book(page).getByRole("button", { name: "c5", exact: true }).click();
  await book(page).getByRole("button", { name: "Nf3", exact: true }).click();
  await expect(book(page).getByRole("button", { name: "d6", exact: true })).toBeVisible();
  await expect(book(page).getByRole("alert")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("incomplete downloads retry, corrupt caches are replaced, and the old multi-file cache is retired", async ({ page }) => {
  await page.addInitScript(() => {
    void caches.open("freebase-opening-books-v1").then((cache) => cache.put("/old-part.book", new Response("previous book")));
  });
  await page.route("**/millionbase.book", (route) => route.fulfill({ body: "incomplete" }));
  await page.goto("./");
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  await expect(book(page).getByRole("alert")).toContainText("incomplete or damaged");
  await expect(book(page).getByText("No moves in this book", { exact: false })).toHaveCount(0);
  expect(await page.evaluate(async () => caches.has("freebase-opening-books-v1"))).toBe(true);
  expect(await cachedFiles(page)).toBe(0);
  await page.unroute("**/millionbase.book");
  await book(page).getByRole("button", { name: "Retry", exact: true }).click();
  await expect(book(page)).toContainText(`${rootGames} games with book continuations`);
  await expect.poll(() => page.evaluate(async () => caches.has("freebase-opening-books-v1"))).toBe(false);
  await page.evaluate(async () => {
    const base = "/freebase/src/", { bookCache } = await import(base + "book-cache.ts");
    const cache = (await bookCache())!;
    for (const key of await cache.keys()) if (key.url.endsWith(".book")) await cache.put(key.url, new Response("broken cached bytes"));
  });
  const downloads: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith(".book")) downloads.push(r.url()); });
  await page.reload();
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  await expect(book(page)).toContainText(`${rootGames} games with book continuations`);
  expect(downloads).toHaveLength(1);
});

test("the board and local books stay usable during download; returning uses the latest position", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const downloads: string[] = [];
  await page.route("**/millionbase.book", async (route) => {
    downloads.push(route.request().url());
    await gate;
    await route.continue().catch(() => {});
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  const panel = book(page);
  await expect(panel.getByRole("progressbar", { name: "Book download" })).toBeVisible();
  const entry = Buffer.alloc(16);
  entry.writeBigUInt64BE(0x463b96181691fc9cn);
  entry.writeUInt16BE((11 << 6) | 27, 8); // d4
  entry.writeUInt16BE(7, 10);
  await page.getByLabel("Open Polyglot book").setInputFiles({ name: "my-book.bin", mimeType: "application/octet-stream", buffer: entry });
  await panel.getByRole("button", { name: "d4", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("1. d4");
  await page.getByRole("button", { name: "Engine", exact: true }).click();
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  await expect(panel.getByRole("combobox").locator("option:checked")).toHaveText("my-book.bin");
  await panel.getByRole("combobox").selectOption("millionbase");
  await expect(panel.getByRole("progressbar", { name: "Book download" })).toBeVisible();
  release();
  await expect(panel.getByRole("button", { name: "Nf6", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "e4", exact: true })).toHaveCount(0);
  expect(downloads).toHaveLength(1);
});

test("streaming download reports byte progress, stops cleanly and can restart", async ({ page }) => {
  // Slow a real response stream so intermediate progress/cancellation can be observed.
  await page.addInitScript(() => {
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await fetchOriginal(...args);
      if (!String(args[0]).endsWith("millionbase.book") || !response.body) return response;
      const reader = response.body.getReader();
      let pending: Uint8Array | undefined, offset = 0;
      return new Response(new ReadableStream({
        async pull(controller) {
          if (!pending || offset >= pending.byteLength) {
            const { value, done } = await reader.read();
            if (done) { controller.close(); return; }
            pending = value; offset = 0;
          }
          await new Promise((resolve) => setTimeout(resolve, 10));
          const end = Math.min(offset + 65536, pending.byteLength);
          controller.enqueue(pending.subarray(offset, end)); offset = end;
        },
        cancel() { return reader.cancel(); },
      }), { status: response.status, headers: response.headers });
    };
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  const panel = book(page), progress = panel.getByRole("progressbar", { name: "Book download" });
  await expect.poll(async () => Number(await progress.getAttribute("value"))).toBeGreaterThan(0);
  expect(Number(await progress.getAttribute("value"))).toBeLessThan(30619695);
  await panel.getByRole("button", { name: "Stop download" }).click();
  await expect(panel).toContainText("Book download stopped.");
  await expect(panel.getByRole("button", { name: "e4", exact: true })).toHaveCount(0);
  expect(await cachedFiles(page)).toBe(0);
  await panel.getByRole("button", { name: "Retry download" }).click();
  await expect(panel.getByRole("button", { name: "e4", exact: true })).toBeVisible({ timeout: 45000 });
  await panel.locator("summary").click();
  await expect(panel).toContainText("Complete book saved on this device.");
});

for (const failure of ["blocked", "quota"] as const) test(`${failure} storage still allows the full book for this visit`, async ({ page }) => {
  await page.addInitScript((failure) => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name: string, version?: number) => {
      if (name === "freebase-default-book") throw new DOMException(failure === "quota" ? "Full" : "Blocked", failure === "quota" ? "QuotaExceededError" : "SecurityError");
      return open(name, version);
    };
    if (failure === "blocked") Object.defineProperty(window, "caches", { value: { open: () => Promise.reject(new Error("blocked")) } });
    else Cache.prototype.put = () => Promise.reject(new DOMException("Full", "QuotaExceededError"));
  }, failure);
  await open(page);
  await book(page).locator("summary").click();
  await expect(book(page)).toContainText("Book ready for this visit. Browser storage is unavailable");
  await expect(book(page).getByText("Complete book saved on this device.", { exact: false })).toHaveCount(0);
  await book(page).getByRole("button", { name: "e4", exact: true }).click();
  await expect(book(page).getByRole("button", { name: "c5", exact: true })).toBeVisible();
});
