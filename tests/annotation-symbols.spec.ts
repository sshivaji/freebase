import { test, expect, type Page } from "@playwright/test";

const pgn = '[White "Symbols"]\n1.e4 $1 $11 $22 $141 {Keep original note} e5 (1...c5 $6 $19 $142 {Sideline note} 2.Nf3 d6) 2.Nf3 Nc6 *';

async function openSymbols(page: Page) {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: {
    writeText: async (text: string) => { document.documentElement.dataset.copiedPgn = text; },
  } }));
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toContainText("My games");
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByLabel("PGN text").fill(pgn);
  await page.getByRole("button", { name: "Open as game", exact: true }).click();
}

async function copyGame(page: Page) {
  await page.getByRole("button", { name: "Copy game", exact: true }).click();
  return page.evaluate(() => document.documentElement.dataset.copiedPgn!);
}

test("move and position symbols replace independently, preserve imported annotations, undo and survive save/reload", async ({ page }) => {
  await openSymbols(page);
  const notation = page.getByLabel("Game notation");
  const good = page.getByRole("button", { name: "Good move (!)", exact: true });
  const brilliant = page.getByRole("button", { name: "Brilliant move (!!)", exact: true });
  const position = page.getByRole("combobox", { name: "Position assessment", exact: true });
  await expect(good).toBeDisabled();
  await expect(position).toBeDisabled();
  await notation.getByRole("button", { name: /^1\. e4/ }).click();
  await expect(good).toHaveAttribute("aria-pressed", "true");
  await expect(position).toHaveValue("11");
  await expect(position.locator("option:checked")).toContainText("Imported position symbol");
  await brilliant.click();
  await expect(good).toHaveAttribute("aria-pressed", "false");
  await expect(brilliant).toHaveAttribute("aria-pressed", "true");
  await position.selectOption("18");
  await expect(notation.getByRole("button", { name: /^1\. e4/ })).toHaveAttribute("aria-label", "1. e4$22$141!!+-");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(position).toHaveValue("11");
  await expect(brilliant).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(position).toHaveValue("18");
  await brilliant.click(); // Clicking the active move symbol clears only move quality.
  await expect(brilliant).toHaveAttribute("aria-pressed", "false");
  await expect(position).toHaveValue("18");
  await brilliant.click();

  await notation.getByRole("button", { name: /^1\.\.\. c5/ }).click();
  const dubious = page.getByRole("button", { name: "Dubious move (?!)", exact: true });
  await expect(dubious).toHaveAttribute("aria-pressed", "true");
  await position.selectOption("16");
  await page.getByRole("button", { name: "Clear move annotation", exact: true }).click();
  await expect(position).toHaveValue("16");
  await dubious.click();
  await position.selectOption("0");
  await expect(dubious).toHaveAttribute("aria-pressed", "true");
  await position.selectOption("16");
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("button", { name: /^Save game/ })).toHaveText("Save game");
  const exported = await copyGame(page);
  expect(exported).toContain("1. e4 $22 $141 $18 $3 {Keep original note}");
  expect(exported).toContain("(1... c5 $142 $6 $16 {Sideline note}");
  expect(exported).not.toContain("$11");
  expect(exported).not.toContain("$19");
  await page.reload();
  await page.locator(".fb-game-table").getByRole("button", { name: "Symbols", exact: true }).click();
  expect(await copyGame(page)).toBe(exported);
});

test("annotation shortcuts toggle symbols without affecting typing or the replay cursor on a small screen", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSymbols(page);
  const notation = page.getByLabel("Game notation");
  const move = notation.getByRole("button", { name: /^1\.\.\. c5/ });
  await move.click();
  const navigation = await page.locator(".fb-navigation").innerText();
  const interesting = page.getByRole("button", { name: "Interesting move (!?)", exact: true });
  await page.keyboard.press("Alt+5");
  await expect(interesting).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Dubious move (?!)", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("combobox", { name: "Position assessment", exact: true })).toHaveValue("19");
  await expect(page.locator(".fb-navigation")).toHaveText(navigation, { useInnerText: true });
  await page.getByRole("textbox", { name: "Search games", exact: true }).focus();
  await page.keyboard.press("Alt+2");
  await expect(interesting).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Edit comment", exact: true }).click();
  await page.keyboard.press("Alt+2");
  await page.keyboard.press("Escape");
  await expect(interesting).toHaveAttribute("aria-pressed", "true");
  await interesting.focus();
  await page.keyboard.press("Alt+5");
  await expect(interesting).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Alt+3");
  await expect(page.getByRole("button", { name: "Brilliant move (!!)", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("annotation-controls-mobile.png"), fullPage: true });
});
