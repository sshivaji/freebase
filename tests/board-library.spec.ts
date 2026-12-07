import { test, expect } from "@playwright/test";

test("Library searches stay in place when a game opens on the Board", async ({ page }) => {
  await page.goto("./");
  const navigation = page.getByRole("navigation", { name: "Workspace views" });
  const board = navigation.getByRole("button", { name: "Board", exact: true });
  const library = navigation.getByRole("button", { name: "Library", exact: true });
  await expect(board).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".fb-board")).toBeVisible();
  await expect(page.locator("#workspace-games")).toBeHidden();
  const commands = page.getByRole("navigation", { name: "Workspace commands" });
  const collection = commands.getByRole("combobox", { name: "Active collection" });
  await commands.locator("summary", { hasText: "File" }).click();
  await expect(page.getByRole("button", { name: "Open database", exact: true })).toBeEnabled();

  await page.locator("input[accept*='.pgn']").setInputFiles({
    name: "Opening notes.pgn",
    mimeType: "application/x-chess-pgn",
    buffer: Buffer.from('[Event "Winawer notes"]\n[White "Anders"]\n[Black "Lena"]\n\n1.e4 e6 2.d4 d5 *\n\n[Event "Other game"]\n[White "Nora"]\n[Black "Sam"]\n\n1.d4 d5 *'),
  });
  await expect(library).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("status").filter({ hasText: "2 games imported" })).toBeVisible();
  await expect(page.locator(".fb-board")).toBeHidden();
  await expect(collection.locator("option:checked")).toHaveText("Opening notes");
  const results = page.getByRole("region", { name: "Game list" });
  const search = results.getByRole("textbox", { name: "Search games" });
  await search.fill("Anders");
  await expect(results.locator("tbody tr")).toHaveCount(1);
  await results.getByRole("row", { name: "Open Anders – Lena" }).click();
  await expect(board).toHaveAttribute("aria-current", "page");
  const move = page.getByLabel("Game notation").getByRole("button", { name: "2. d4", exact: true });
  await move.click();
  await expect(move).toHaveAttribute("aria-current", "step");

  await library.click();
  await expect(search).toHaveValue("Anders");
  await expect(results.locator("tbody tr")).toHaveCount(1);
  await board.click();
  await expect(move).toHaveAttribute("aria-current", "step");
  await expect(collection.locator("option:checked")).toHaveText("Opening notes");
  await commands.locator("summary", { hasText: "File" }).click();
  await commands.getByRole("combobox", { name: "Save to database" }).selectOption({ label: "My games" });
  await expect(page.getByText("Save to My games", { exact: true })).toBeVisible();
  await expect(collection.locator("option:checked")).toHaveText("Opening notes");
  await commands.locator("summary", { hasText: "View" }).click();
  await commands.getByRole("button", { name: "Show game list on Board" }).click();
  await expect(search).toBeVisible();
  await expect(move).toHaveAttribute("aria-current", "step");
  await page.reload();
  await expect(board).toHaveAttribute("aria-current", "page");
  await expect(search).toBeVisible();
  await expect(move).toHaveAttribute("aria-current", "step");

  await commands.locator("summary", { hasText: "File" }).click();
  await page.getByRole("button", { name: "New study", exact: true }).click();
  const newStudy = page.getByRole("dialog", { name: "New study" });
  await newStudy.getByRole("textbox", { name: "Study name" }).fill("French Defence");
  await newStudy.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("region", { name: "Study chapters" })).toBeVisible();
  await expect(collection.locator("option:checked")).toHaveText("French Defence");
  await collection.selectOption({ label: "Opening notes" });
  await expect(board).toHaveAttribute("aria-current", "page");
  await expect(move).toHaveAttribute("aria-current", "step");
  await page.getByRole("button", { name: "Add to study…" }).click();
  await page.getByRole("textbox", { name: "Chapter name" }).fill("Winawer starting point");
  await page.getByRole("button", { name: "Add chapter" }).click();
  await expect(page.getByRole("heading", { name: "Winawer starting point", exact: true })).toBeVisible();
  await expect(move).toHaveAttribute("aria-current", "step");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Winawer starting point", exact: true })).toBeVisible();
  await expect(collection.locator("option:checked")).toHaveText("French Defence");
  await expect(move).toHaveAttribute("aria-current", "step");
});

test("the command menus open one at a time and close with Escape", async ({ page }) => {
  await page.goto("./");
  const commands = page.getByRole("navigation", { name: "Workspace commands" });
  const file = commands.getByText("File", { exact: true });
  const game = commands.getByText("Game", { exact: true });
  await file.click();
  await expect(commands.getByRole("button", { name: "Open database", exact: true })).toBeVisible();
  await game.click();
  await expect(commands.getByRole("button", { name: "Open database", exact: true })).toBeHidden();
  const setup = commands.getByRole("button", { name: "Set position", exact: true });
  await expect(setup).toBeEnabled();
  await setup.focus();
  await page.keyboard.press("Escape");
  await expect(setup).toBeHidden();
  await expect(game).toBeFocused();
});

test("the engine stays available when pinned beside an opening source", async ({ page }) => {
  await page.route("**/engines/stockfish-18-lite-single.js", route => route.fulfill({
    contentType: "application/javascript",
    body: `
      self.onmessage = ({data}) => {
        if (data === 'uci') postMessage('uciok');
        if (data === 'isready') postMessage('readyok');
        if (data.startsWith('go ')) {
          postMessage('info depth 8 multipv 1 score cp 12 pv e2e4 e7e5 g1f3');
          postMessage('bestmove e2e4');
        }
      };
    `,
  }));
  await page.goto("./");
  const tools = page.getByRole("navigation", { name: "Board tools" });
  const engine = page.getByRole("region", { name: "Primary engine" });
  await engine.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(engine.getByRole("button", { name: "1. e4", exact: true })).toBeVisible();
  await tools.getByRole("button", { name: "Pin engine", exact: true }).click();
  await tools.getByRole("button", { name: "Explore", exact: true }).click();
  const source = page.getByRole("combobox", { name: "Source", exact: true });
  await expect(source).toHaveValue("tree");
  await source.selectOption("book");
  await expect(page.getByRole("combobox", { name: "Opening book source" })).toBeVisible();
  await expect(engine.getByRole("button", { name: "1. e4", exact: true })).toBeVisible();

  const navigation = page.getByRole("navigation", { name: "Workspace views" });
  await navigation.getByRole("button", { name: "Library" }).click();
  await expect(engine).toBeHidden();
  await navigation.getByRole("button", { name: "Board" }).click();
  await expect(source).toHaveValue("book");
  await expect(engine.getByRole("button", { name: "1. e4", exact: true })).toBeVisible();
  await tools.getByRole("button", { name: "Unpin engine" }).click();
  await expect(engine).toBeHidden();
  await tools.getByRole("button", { name: "Engine", exact: true }).click();
  await expect(engine.getByRole("button", { name: "1. e4", exact: true })).toBeVisible();
});
