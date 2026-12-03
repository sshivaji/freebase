import { test, expect } from "@playwright/test";

// Exercise the actual bundled WASM, not mocked UCI responses.
for (const mode of ["lite", "full", "berserk", "stormphrax", "reckless"] as const) {
  test(`${mode}: legal MultiPV, repeated searches and White-perspective mate scores`, async ({ page }) => {
    await page.goto("./");
    const result = await page.evaluate(async (mode) => {
      const base = "/freebase/src/";
      const { BrowserEngine, pvSan } = await import(base + "engine.ts");
      const { parseGame } = await import(base + "model.ts");
      const engine = new BrowserEngine(mode);
      const positions = ["1. e4 e5 *", "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 *", "1. f3 e5 2. g4 *"];
      const searches = [];
      try {
        for (const pgn of positions) {
          const tree = parseGame(pgn), node = tree.nodes.length - 1;
          const lines = await engine.search(tree, node, { depth: 8, lines: pgn === positions[0] ? 3 : 1 });
          searches.push(lines.map((line: any) => ({ ...line, legal: pvSan(tree.nodes[node].fen, line.pv).length === line.pv.length })));
        }
        return searches;
      } finally { engine.close(); }
    }, mode);
    expect(result[0]).toHaveLength(3);
    expect(new Set(result[0].map((line: any) => line.pv[0])).size).toBe(3);
    expect(result.flat().every((line: any) => line.legal && line.depth >= 8 && line.pv.length)).toBe(true);
    expect(result[1][0].score).toEqual({ type: "mate", value: 1 });
    expect(result[2][0].score).toEqual({ type: "mate", value: -1 });
  });
}

for (const [mode, name] of [["berserk", "Berserk 14"], ["stormphrax", "Stormphrax 8"], ["reckless", "Reckless 0.10 dev"]] as const) {
  test(`${name}: select, analyze, insert a line, practice and remember selection`, async ({ page }) => {
    const external: string[] = [];
    page.on("request", (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith("http://127.0.0.1:")) external.push(r.url()); });
    await page.goto("./");
    const panel = page.locator(".fb-engine");
    await page.getByRole("combobox", { name: "Engine", exact: true }).selectOption(mode);
    await expect(panel.getByLabel("Play strength")).toHaveCount(0);
    await expect(panel).toContainText("Play at full strength");
    await panel.getByRole("button", { name: "Settings", exact: true }).click();
    if (mode === "reckless") {
      await expect(panel.getByLabel("Hash", { exact: true })).toHaveCount(0);
      await expect(panel).toContainText("Hash: 16 MB");
    }
    await panel.getByLabel("Depth", { exact: true }).fill("8");
    await panel.getByRole("button", { name: "Start analysis", exact: true }).click();
    await expect(panel).toContainText("Search complete");
    await expect(panel.locator(".fb-pv")).toHaveCount(3);
    await panel.locator(".fb-pv button").first().click();
    await expect(page.locator(".fb-notation button")).not.toHaveCount(0);
    await panel.getByRole("button", { name: "Stop", exact: true }).click();
    await page.reload();
    await expect(page.getByRole("combobox", { name: "Engine", exact: true })).toHaveValue(mode);
    // Fresh game, then play e4 against the selected real engine.
    await page.getByRole("button", { name: "New game", exact: true }).click();
    await panel.getByRole("button", { name: "Play from here", exact: true }).click();
    await page.locator(".fb-board").scrollIntoViewIfNeeded();
    for (const square of ["e2", "e4"]) {
      const b = (await page.locator(".fb-board").boundingBox())!;
      await page.mouse.click(b.x + 4.5 * b.width / 8, b.y + (8.5 - Number(square[1])) * b.height / 8);
    }
    await expect(page.locator(".fb-navigation")).toContainText("1…", { timeout: 15000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(external).toEqual([]);
    await page.getByRole("button", { name: "End practice", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });

  test(`${name}: whole-game analysis saves evaluations and correctly attributes alternatives`, async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
    await page.locator("input[type=file]").first().setInputFiles({
      name: "engine-review.pgn", mimeType: "application/x-chess-pgn",
      buffer: Buffer.from('[White "Review"]\n[Black "Opponent"]\n[Result "*"]\n1. f3 {Keep this note} e5 2. g4 Nc6 *'),
    });
    await expect(page.getByRole("status")).toContainText("1 games imported");
    await page.locator(".fb-game-table").getByRole("button", { name: "Review", exact: true }).click();
    await page.getByRole("combobox", { name: "Engine", exact: true }).selectOption(mode);
    await page.getByRole("button", { name: "Analyze whole game…", exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Analysis engine" })).toHaveValue(mode);
    await page.getByLabel("Depth per position").fill("6");
    await page.getByRole("button", { name: "Analyze and save", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Analysis saved");
    await page.locator(".fb-games-head summary").click();
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export entire database", exact: true }).click();
    const stream = await (await downloading).createReadStream();
    const parts: Buffer[] = [];
    for await (const part of stream!) parts.push(part);
    const pgn = Buffer.concat(parts).toString();
    expect(pgn).toContain("[%eval");
    expect(pgn).toContain("Keep this note");
    expect(pgn).toContain(`${name} alternative`);
    expect(pgn).not.toContain("Stockfish alternative");
  });
}

test("failed engine loading reports an error and changing engine recovers", async ({ page }) => {
  // Block the worker entry request: Firefox does not expose every synchronous
  // importScripts request to Playwright's page router.
  await page.route("**/engine-worker.js?engine=berserk", (route) => route.abort());
  await page.goto("./");
  const panel = page.locator(".fb-engine");
  await page.getByRole("combobox", { name: "Engine", exact: true }).selectOption("berserk");
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await panel.getByLabel("Depth", { exact: true }).fill("8");
  await panel.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await page.getByRole("combobox", { name: "Engine", exact: true }).selectOption("lite");
  await expect(panel).toContainText("Search complete");
  await expect(panel.getByRole("alert")).toHaveCount(0);
});

for (const mode of ["stormphrax", "reckless"] as const) {
test(`${mode}: Stop terminates synchronous searches immediately and switching engines restarts cleanly`, async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(async (mode) => {
    const base = "/freebase/src/";
    const { BrowserEngine } = await import(base + "engine.ts");
    const { blankGame } = await import(base + "model.ts");
    const engine = new BrowserEngine(mode);
    try {
      let stopped = false;
      await engine.search(blankGame(), 0, { depth: 30 }, () => {
        if (!stopped) { stopped = true; engine.stop(); }
      });
      return "unexpected completion";
    } catch (e) { return String(e); }
    finally { engine.close(); }
  }, mode);
  expect(result).toContain("Engine stopped");
  const panel = page.locator(".fb-engine");
  await page.getByRole("combobox", { name: "Engine", exact: true }).selectOption("berserk");
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await panel.getByLabel("Depth", { exact: true }).fill("8");
  await panel.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(panel).toContainText("Search complete");
});
}

test("Reckless: a missing WASM part fails promptly and another engine still works", async ({ page }) => {
  await page.route("**/engines/reckless/*.part2", (route) => route.fulfill({ status: 404, body: "Missing" }));
  await page.goto("./");
  const panel = page.locator(".fb-engine");
  await page.getByRole("combobox", { name: "Engine", exact: true }).selectOption("reckless");
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await panel.getByLabel("Depth", { exact: true }).fill("8");
  await panel.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("Unable to download Reckless (404)");
  await page.getByRole("combobox", { name: "Engine", exact: true }).selectOption("lite");
  await expect(panel).toContainText("Search complete");
  await expect(panel.getByRole("alert")).toHaveCount(0);
});
