import { test, expect, type Page } from "@playwright/test";

const endpoint = "https://lichess.org/api/games/user/**";
const games = (count: number) => Array.from({ length: count }, (_, i) =>
  `[Event "Rated blitz game"]\n[Site "https://lichess.org/test${i}"]\n[Date "2026.10.01"]\n[White "Learner"]\n[Black "Opponent ${i}"]\n[Result "1-0"]\n[WhiteElo "2400"]\n[ECO "C50"]\n\n1. e4 {[%clk 0:03:00] [%eval 0.2]} e5 2. Nf3 (2. Bc4 Nc6) Nc6 1-0\n\n`,
).join("");

async function openImport(page: Page) {
  await page.getByRole("button", { name: "Import from Lichess", exact: true }).click();
  await expect(page.getByRole("spinbutton", { name: "Number of games" })).toHaveValue("100");
  await page.getByRole("textbox", { name: "Lichess username" }).fill("Learner");
}

test("default Lichess import creates a searchable, replayable database of 100 games", async ({ page }) => {
  const requests: URL[] = [];
  await page.route(endpoint, async (route) => {
    requests.push(new URL(route.request().url()));
    expect(route.request().headers().accept).toBe("application/x-chess-pgn");
    expect(route.request().headers().authorization).toBeUndefined();
    await route.fulfill({ contentType: "application/x-chess-pgn", body: games(100) });
  });
  await page.goto("./");
  await openImport(page);
  await page.getByRole("button", { name: "Create database and import" }).click();
  await expect(page.getByRole("status")).toContainText("100 games imported");
  expect(requests).toHaveLength(1);
  expect(requests[0].pathname).toBe("/api/games/user/Learner");
  expect(Object.fromEntries(requests[0].searchParams)).toMatchObject({
    max: "100", sort: "dateDesc", moves: "true", tags: "true", ongoing: "false", finished: "true",
    clocks: "true", evals: "true", opening: "true", literate: "true",
    perfType: "ultraBullet,bullet,blitz,rapid,classical,correspondence",
  });
  await expect(page.locator(".fb-db")).toHaveCount(2);
  await expect(page.locator(".fb-db.active")).toContainText("Lichess · Learner");
  await expect(page.locator(".fb-games-head")).toContainText("100 of 100");
  await page.getByRole("textbox", { name: "Search games" }).fill("Opponent 99");
  await expect(page.locator(".fb-games-head")).toContainText("1 of 100");
  await page.locator(".fb-game-table").getByRole("button", { name: "Opponent 99", exact: true }).click();
  await page.locator(".fb-notation").getByRole("button", { name: "2. Nf3", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("2. ♘f3");
  await expect(page.locator(".fb-notation").getByRole("button", { name: "2. Bc4", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator(".fb-db.active")).toContainText("Lichess · Learner");
  await expect(page.locator(".fb-games-head")).toContainText("100 of 100");
});

test("editable count accepts fewer available games, and downloaded annotations survive export", async ({ page }) => {
  await page.route(endpoint, async (route) => {
    expect(new URL(route.request().url()).searchParams.get("max")).toBe("25");
    await route.fulfill({ contentType: "application/x-chess-pgn", body: games(3) });
  });
  await page.goto("./");
  await page.setViewportSize({ width: 390, height: 844 });
  await openImport(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("textbox", { name: "Lichess username" }).fill(" @Learner ");
  await page.getByRole("spinbutton", { name: "Number of games" }).fill("25");
  await page.getByRole("button", { name: "Create database and import" }).click();
  await expect(page.getByRole("status")).toContainText("3 games imported");
  await page.locator(".fb-games-head summary").click();
  const pendingDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export entire database", exact: true }).click();
  const stream = await (await pendingDownload).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  const pgn = Buffer.concat(chunks).toString();
  expect(pgn.match(/\[White "Learner"\]/g)).toHaveLength(3);
  expect(pgn).toContain("[%clk 0:03:00] [%eval 0.2]");
  expect(pgn).toContain("(2. Bc4 Nc6)");
});

for (const [status, body, message] of [
  [404, "User not found", "could not find or export games"],
  [429, "Rate limited", "Wait at least a minute"],
  [503, "Unavailable", "HTTP 503"],
  [200, "\n\n", "No completed standard games"],
  [200, "<html>Error page</html>", "did not return a PGN"],
] as const) {
  test(`Lichess ${status} ${message} leaves the existing databases intact`, async ({ page }) => {
    let calls = 0;
    await page.route(endpoint, async (route) => {
      calls++;
      await route.fulfill({ status, body });
    });
    await page.goto("./");
    await openImport(page);
    await page.getByRole("button", { name: "Create database and import" }).click();
    await expect(page.getByRole("alert")).toContainText(message);
    expect(calls).toBe(1);
    await expect(page.locator(".fb-db")).toHaveCount(1);
    await expect(page.locator(".fb-db.active")).toContainText("My games");
    await expect(page.getByRole("button", { name: "Import from Lichess", exact: true })).toBeEnabled();
  });
}

test("stopping a Lichess download creates no database and allows another import", async ({ page }) => {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  let calls = 0;
  await page.route(endpoint, async (route) => {
    if (++calls === 1) await waiting;
    await route.fulfill({ contentType: "application/x-chess-pgn", body: games(1) }).catch(() => {});
  });
  await page.goto("./");
  await openImport(page);
  await page.getByRole("button", { name: "Create database and import" }).click();
  await expect.poll(() => calls).toBe(1);
  await expect(page.getByRole("status")).toContainText("Downloading");
  await page.getByRole("status").getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Lichess import cancelled");
  release();
  await expect(page.locator(".fb-db")).toHaveCount(1);
  await openImport(page);
  await page.getByRole("button", { name: "Create database and import" }).click();
  await expect(page.getByRole("status")).toContainText("1 games imported");
  await expect(page.locator(".fb-db")).toHaveCount(2);
});
