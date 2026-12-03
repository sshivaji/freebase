import { test, expect, type Page } from "@playwright/test";
import { Chess } from "chess.js";

async function diagram(page: Page, selector: string, orientation: "white" | "black" = "white") {
  return page.locator(selector).evaluate((host, orientation) => {
    const board = host.getBoundingClientRect();
    return [...host.querySelectorAll("piece:not(.ghost)")].map((piece) => {
      const rect = piece.getBoundingClientRect();
      const x = Math.round((rect.x - board.x) / (board.width / 8));
      const y = Math.round((rect.y - board.y) / (board.height / 8));
      const file = orientation === "white" ? x : 7 - x, rank = orientation === "white" ? 8 - y : y + 1;
      const color = piece.classList.contains("white") ? "w" : "b";
      const role = ["pawn", "knight", "bishop", "rook", "queen", "king"].find((role) => piece.classList.contains(role))!;
      return `${String.fromCharCode(97 + file)}${rank}:${color}${role === "knight" ? "n" : role[0]}`;
    }).sort();
  }, orientation);
}
const pieces = (chess: Chess) => chess.board().flat().filter((piece) => !!piece).map((p) => `${p!.square}:${p!.color}${p!.type}`).sort();
async function analyze(page: Page) {
  await page.goto("./");
  const panel = page.locator(".fb-engine");
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await panel.getByLabel("Depth", { exact: true }).fill("6");
  await panel.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(panel).toContainText("Search complete");
}

test("real engine hover previews the selected ply without changing the game; flip, keyboard and click work", async ({ page }) => {
  await analyze(page);
  const moves = page.locator(".fb-pv").first().locator("button");
  expect(await moves.count()).toBeGreaterThan(2);
  const expected = new Chess();
  for (let i = 0; i <= 2; i++) expected.move((await moves.nth(i).getAttribute("aria-label"))!.replace(/^\d+[.…]+\s*/, ""));
  const mainBefore = await diagram(page, ".fb-board");
  await moves.nth(2).hover();
  const preview = page.getByRole("tooltip");
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute("data-fen", expected.fen());
  await expect.poll(() => diagram(page, ".fb-preview-board")).toEqual(pieces(expected));
  expect(await diagram(page, ".fb-board")).toEqual(mainBefore);
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
  await expect(preview.locator("coords")).toHaveCount(0);
  await expect(preview.locator("square.last-move")).toHaveCount(2);
  // The diagram remains readable when the pointer moves onto it.
  await preview.hover();
  await page.waitForTimeout(200);
  await expect(preview).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  // Switch to keyboard modality and focus the same move.
  await page.keyboard.press("Tab");
  await moves.nth(2).focus();
  await expect(preview).toHaveAttribute("data-fen", expected.fen());
  expect(await moves.nth(2).getAttribute("aria-describedby")).toBe(await preview.getAttribute("id"));
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Flip board", exact: true }).click();
  await moves.nth(2).hover();
  await expect(preview).toBeVisible();
  await expect.poll(() => diagram(page, ".fb-preview-board", "black")).toEqual(pieces(expected));
  const bounds = (await preview.boundingBox())!, viewport = page.viewportSize()!;
  expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
  expect(bounds.y).toBeGreaterThanOrEqual(0); expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
  await moves.nth(2).click();
  await expect(preview).toHaveCount(0);
  await expect.poll(() => diagram(page, ".fb-board", "black")).toEqual(pieces(expected));
});

// Controlled UCI continuations exercise special moves without relying on engine preference.
for (const sample of [
  { name: "both castlings", fen: "r3k2r/ppp2ppp/2n5/8/8/2N5/PPP2PPP/R3K2R w KQkq - 0 10", pv: ["e1g1", "e8c8"], index: 1 },
  { name: "promotion", fen: "7k/P7/8/8/8/8/8/7K w - - 0 1", pv: ["a7a8q", "h8g7"], index: 0 },
  { name: "en passant", fen: "7k/8/8/3pP3/8/8/8/7K w - d6 0 18", pv: ["e5d6", "h8g7"], index: 0 },
]) test(`preview correctly renders ${sample.name} from a custom starting position`, async ({ page }) => {
  await page.route("**/engines/stockfish-18-lite-single.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    self.onmessage = ({data}) => {
      if (data === 'uci') postMessage('uciok');
      if (data === 'isready') postMessage('readyok');
      if (data.startsWith('go ')) {
        postMessage('info depth 6 multipv 1 score cp 10 pv ${sample.pv.join(" ")}');
        postMessage('bestmove ${sample.pv[0]}');
      }
    };` }));
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Set position", exact: true }).click();
  await page.locator("summary", { hasText: "Paste FEN" }).click();
  await page.getByRole("textbox", { name: "FEN", exact: true }).fill(sample.fen);
  await page.getByRole("button", { name: "Load FEN", exact: true }).click();
  await page.getByRole("button", { name: "Apply position", exact: true }).click();
  await page.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(page.locator(".fb-engine")).toContainText("Search complete");
  const before = await diagram(page, ".fb-board"), expected = new Chess(sample.fen);
  for (const uci of sample.pv.slice(0, sample.index + 1)) expected.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  await page.locator(".fb-pv button").nth(sample.index).hover();
  await expect(page.getByRole("tooltip")).toHaveAttribute("data-fen", expected.fen());
  await expect.poll(() => diagram(page, ".fb-preview-board")).toEqual(pieces(expected));
  expect(await diagram(page, ".fb-board")).toEqual(before);
  // Scrolling dismisses the floating board so it cannot become detached from its move.
  await page.locator(".fb-engine-lines").evaluate((el) => el.dispatchEvent(new Event("scroll")));
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});

test("hover follows live PV updates and disappears when switching panels", async ({ page }) => {
  await page.route("**/engines/stockfish-18-lite-single.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    self.onmessage = ({data}) => {
      if (data === 'uci') postMessage('uciok');
      if (data === 'isready') postMessage('readyok');
      if (data.startsWith('go ')) {
        postMessage('info depth 4 multipv 1 score cp 10 pv e2e4 e7e5 g1f3');
        setTimeout(() => {
          postMessage('info depth 6 multipv 1 score cp 20 pv d2d4 d7d5 c2c4');
          postMessage('bestmove d2d4');
        }, 2000);
      }
    };` }));
  await page.goto("./");
  await page.getByRole("button", { name: "Start analysis", exact: true }).click();
  const move = page.locator(".fb-pv button").first();
  await expect(move).toHaveAttribute("aria-label", "1. e4");
  await move.hover();
  const anchorBefore = (await move.boundingBox())!;
  const first = new Chess(); first.move("e4");
  await expect(page.getByRole("tooltip")).toHaveAttribute("data-fen", first.fen());
  const next = new Chess(); next.move("d4");
  await expect(page.getByRole("tooltip")).toHaveAttribute("data-fen", next.fen());
  await expect.poll(() => diagram(page, ".fb-preview-board")).toEqual(pieces(next));
  const anchorAfter = (await move.boundingBox())!;
  expect(Math.abs(anchorBefore.y - anchorAfter.y)).toBeLessThan(1);
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});
