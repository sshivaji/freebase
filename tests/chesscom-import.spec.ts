import { test, expect, type Page } from "@playwright/test";

const endpoint = "https://api.chess.com/pub/player/**";
const root = "https://api.chess.com/pub/player/learner/games";
const games = (count: number, offset = 0) => Array.from({ length: count }, (_, n) => {
  const id = n + offset;
  return {
    uuid: `game-${id}`, rules: "chess", end_time: 1700000000 + id,
    pgn: `[Event "Live Chess"]\n[Site "https://www.chess.com/game/live/${id}"]\n[Date "2026.10.01"]\n[White "Learner"]\n[Black "Opponent ${id}"]\n[Result "1-0"]\n[WhiteElo "2400"]\n[ECO "C50"]\n\n1. e4 {[%clk 0:03:00]} e5 2. Nf3 Nc6 1-0`,
  };
});

async function openImport(page: Page) {
  await page.getByRole("button", { name: "Import from Chess.com", exact: true }).click();
  await expect(page.getByRole("spinbutton", { name: "Number of games" })).toHaveValue("100");
  await page.getByRole("textbox", { name: "Chess.com username" }).fill(" @Learner ");
}

test("Chess.com imports the latest 100 across months into a searchable, replayable, persistent database", async ({ page }) => {
  const requests: string[] = [];
  await page.route(endpoint, async (route) => {
    const url = route.request().url();
    requests.push(url);
    expect(route.request().headers().authorization).toBeUndefined();
    const body = url.endsWith("/archives") ? { archives: [`${root}/2026/08`, `${root}/2026/09`, `${root}/2026/10`] }
      : url.endsWith("/10") ? { games: games(25, 100) } : { games: games(100) };
    await route.fulfill({ json: body });
  });
  await page.goto("./");
  await openImport(page);
  await page.getByRole("button", { name: "Create database and import" }).click();
  await expect(page.getByRole("status")).toContainText("100 games imported");
  expect(requests).toEqual([`${root}/archives`, `${root}/2026/10`, `${root}/2026/09`]);
  await expect(page.locator(".fb-db.active")).toContainText("Chess.com · learner");
  await expect(page.locator(".fb-games-head")).toContainText("100 of 100");
  await page.getByRole("textbox", { name: "Search games" }).fill("Opponent 124");
  await expect(page.locator(".fb-games-head")).toContainText("1 of 100");
  await page.locator(".fb-game-table").getByRole("button", { name: "Opponent 124", exact: true }).click();
  await page.locator(".fb-notation").getByRole("button", { name: "2. Nf3", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("2. ♘f3");
  await page.getByRole("textbox", { name: "Search games" }).fill("Opponent 24");
  await expect(page.locator(".fb-games-head")).toContainText("0 of 100");
  await page.reload();
  await expect(page.locator(".fb-db.active")).toContainText("Chess.com · learner");
  await expect(page.locator(".fb-games-head")).toContainText("100 of 100");
});

test("editable count and fewer available games work on mobile and preserve PGN clocks", async ({ page }) => {
  await page.route(endpoint, async (route) => {
    await route.fulfill({ json: route.request().url().endsWith("/archives")
      ? { archives: [`${root}/2026/10`] } : { games: games(3) } });
  });
  await page.goto("./");
  await page.setViewportSize({ width: 390, height: 844 });
  await openImport(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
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
  expect(pgn).toContain("[%clk 0:03:00]");
});

for (const [status, body, message] of [
  [404, { message: "Not found" }, "could not find this player"],
  [429, {}, "limiting downloads"],
  [200, { archives: [] }, "No completed standard games"],
  [200, { wrong: [] }, "unexpected archive list"],
] as const) {
  test(`Chess.com ${status} ${message} does not create an empty database`, async ({ page }) => {
    await page.route(endpoint, (route) => route.fulfill({ status, json: body }));
    await page.goto("./");
    await openImport(page);
    await page.getByRole("button", { name: "Create database and import" }).click();
    await expect(page.getByRole("alert")).toContainText(message);
    await expect(page.locator(".fb-db")).toHaveCount(1);
    await expect(page.locator(".fb-db.active")).toContainText("My games");
    await expect(page.getByRole("button", { name: "Import from Chess.com", exact: true })).toBeEnabled();
  });
}

test("Stop cancels a monthly download and a retry can import", async ({ page }) => {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  let monthCalls = 0;
  await page.route(endpoint, async (route) => {
    if (route.request().url().endsWith("/archives")) {
      await route.fulfill({ json: { archives: [`${root}/2026/10`] } });
    } else {
      if (++monthCalls === 1) await waiting;
      await route.fulfill({ json: { games: games(1) } }).catch(() => {});
    }
  });
  await page.goto("./");
  await openImport(page);
  await page.getByRole("button", { name: "Create database and import" }).click();
  await expect.poll(() => monthCalls).toBe(1);
  await expect(page.getByRole("status")).toContainText("Reading Chess.com games from 2026/10");
  await page.getByRole("status").getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Chess.com import cancelled");
  release();
  await expect(page.locator(".fb-db")).toHaveCount(1);
  await openImport(page);
  await page.getByRole("button", { name: "Create database and import" }).click();
  await expect(page.getByRole("status")).toContainText("1 games imported");
  await expect(page.locator(".fb-db")).toHaveCount(2);
});

test("the Chess.com panel opens a collection PGN as a local study with annotated chapters", async ({ page }) => {
  await page.goto("./");
  await page.locator("#fb-sidebar").getByRole("button", { name: "Get databases" }).click();
  const panel = page.getByRole("region", { name: "Chess.com", exact: true });
  await expect(panel.getByRole("button", { name: "Import games from Chess.com" })).toBeEnabled();
  const chooser = page.waitForEvent("filechooser");
  await panel.getByRole("button", { name: "Import collection PGN" }).click();
  const pgn = games(2).map((game, index) => game.pgn.replace("1. e4", index ? "1. e4" : "1. e4 {Keep the center flexible.} (1. d4 d5)")).join("\n\n");
  await (await chooser).setFiles({ name: "Rapid preparation.pgn", mimeType: "application/x-chess-pgn", buffer: Buffer.from(pgn) });
  const chapters = page.getByRole("region", { name: "Repertoire chapters" });
  await expect(chapters.getByRole("heading", { name: "Rapid preparation" })).toBeVisible();
  await expect(chapters.locator(".fb-chapter-name")).toHaveCount(2);
  await page.reload();
  await chapters.locator(".fb-chapter-name").first().click();
  await expect(page.locator(".fb-notation")).toContainText("Keep the center flexible.");
  await expect(page.locator(".fb-notation").getByRole("button", { name: "1. d4", exact: true })).toBeVisible();
});
