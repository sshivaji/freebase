// Test the built static app through its real file picker and UI, without /src
// imports or development APIs. Source files are read-only; the browser profile
// and report are isolated under FREEBASE_REFERENCE_OUTPUT.
import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const source = process.argv[2];
if (!source)
  throw new Error("Usage: node scripts/test-production-import.mjs file.pgn");
const base =
  process.env.FREEBASE_BENCH_URL || "http://127.0.0.1:4290/freebase/";
const output = path.resolve(
  process.env.FREEBASE_REFERENCE_OUTPUT ||
    `test-results/production-${Date.now()}`,
);
await mkdir(output, { recursive: true });
const context = await chromium.launchPersistentContext(
  path.join(output, "profile"),
  {
    executablePath: process.env.FREEBASE_CHROMIUM,
    headless: true,
    locale: "en-US",
    viewport: { width: 1440, height: 1060 },
  },
);
const page = context.pages()[0] || (await context.newPage());
const report = {
  source: path.resolve(source),
  base,
  errors: [],
  externalRequests: [],
};
page.on("pageerror", (error) => report.errors.push(String(error)));
page.on("request", (request) => {
  if (
    /^https?:/.test(request.url()) &&
    new URL(request.url()).origin !== new URL(base).origin
  )
    report.externalRequests.push(request.url());
});
try {
  await page.goto(base);
  await expect(
    page.getByRole("button", { name: "＋ Open database" }),
  ).toBeEnabled();
  await page.evaluate(() => {
    const timing = (window.productionImportTiming = {});
    document.querySelector("input[type=file]").addEventListener(
      "change",
      () => {
        timing.start = performance.now();
      },
      { capture: true, once: true },
    );
    new MutationObserver(() => {
      if (!timing.start) return;
      if (!timing.firstRow && document.querySelector(".fb-game-table tbody tr"))
        timing.firstRow = performance.now();
      if (
        !timing.complete &&
        /\d+ games imported/.test(
          document.querySelector(".fb-status")?.textContent || "",
        )
      )
        timing.complete = performance.now();
    }).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles(path.resolve(source));
  await expect(page.getByRole("status")).toContainText("games imported", {
    timeout: 180000,
  });
  report.status = await page.getByRole("status").innerText();
  report.records = {
    imported: Number(report.status.match(/(\d+) games imported/)?.[1] || 0),
    duplicates: Number(
      report.status.match(/(\d+) exact duplicates skipped/)?.[1] || 0,
    ),
    rejected: Number(report.status.match(/(\d+) games need review/)?.[1] || 0),
  };
  if (process.env.FREEBASE_EXPECT_RECORDS)
    expect(Object.values(report.records).reduce((sum, n) => sum + n, 0)).toBe(
      Number(process.env.FREEBASE_EXPECT_RECORDS),
    );
  report.timing = await page.evaluate(() => {
    const t = window.productionImportTiming;
    return {
      firstRowsMs: Math.round(t.firstRow - t.start),
      completeMs: Math.round(t.complete - t.start),
    };
  });
  if (process.env.FREEBASE_EXPECT_IMPORTED)
    expect(report.status).toContain(
      `${process.env.FREEBASE_EXPECT_IMPORTED} games imported`,
    );
  const first = page.locator(".fb-game-table tbody tr").first();
  const count = page.locator(".fb-games-head .fb-muted");
  const allGames = await count.innerText();
  await first.locator("td").nth(6).click();
  await expect(first).toHaveClass("current");
  await expect(page.locator(".fb-notation .fb-move").first()).toBeInViewport();
  const initial = await page.locator(".fb-navigation").innerText();
  await page.getByRole("button", { name: "Next move", exact: true }).click();
  await expect(page.locator(".fb-navigation")).not.toHaveText(initial);
  await expect(page.locator('.fb-notation [aria-current="step"]')).toBeInViewport();
  await page
    .getByRole("button", { name: "This position", exact: true })
    .click();
  await expect(count).not.toHaveText(allGames);
  await expect(first).toBeVisible();
  report.positionSearch = await page
    .locator(".fb-games-head .fb-muted")
    .innerText();
  await page.getByRole("button", { name: "Clear filters ×" }).click();
  await expect(count).toHaveText(allGames);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const player = await first.getByRole("button").first().innerText();
  await page.getByLabel("white", { exact: true }).fill(player);
  await expect(count).not.toHaveText(allGames);
  await expect(first).toContainText(player);
  report.playerSearch = player;
  await page.getByRole("button", { name: "Clear filters ×" }).click();
  await expect(count).toHaveText(allGames);
  await page.screenshot({
    path: path.join(output, "import.png"),
    fullPage: true,
  });
  await page.reload();
  await expect(page.locator(".fb-game-table tbody tr").first()).toBeVisible();
  report.reloaded = true;
  expect(report.errors).toEqual([]);
  expect(report.externalRequests).toEqual([]);
  report.passed = true;
} catch (error) {
  report.error = String(error);
  process.exitCode = 1;
} finally {
  await writeFile(
    path.join(output, "report.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  await context.close();
}
