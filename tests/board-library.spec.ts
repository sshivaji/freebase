import { expect, test, type Page } from "@playwright/test";

const games = `[Event "Freebase Preview"]
[White "Ada"]
[Black "Boris"]
[Date "2024.04.16"]
[Result "1-0"]
[ECO "C01"]

1. e4 e6 2. d4 d5 3. Nc3 1-0

[Event "Freebase Preview"]
[White "Boris"]
[Black "Ada"]
[Date "2025.04.17"]
[Result "1/2-1/2"]
[ECO "C00"]

1. e4 e6 2. Nc3 d5 1/2-1/2
`;

const navigation = (page: Page) => page.getByRole("navigation", { name: "Workspace views" });
const workspace = (page: Page, name: string) => navigation(page).getByRole("button", { name, exact: true });
const more = (page: Page) => page.locator(".fb-toolbar summary", { hasText: /^More$/ });

async function importGames(page: Page) {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "New game", exact: true })).toBeEnabled();
  await page.locator("input[type=file]").first().setInputFiles({
    name: "Local collection.pgn", mimeType: "application/x-chess-pgn", buffer: Buffer.from(games),
  });
  await expect(page.getByRole("row", { name: "Open Ada – Boris" })).toBeVisible();
}

test("one sidebar connects analysis, library, repertoire and preparation", async ({ page }) => {
  await importGames(page);
  await expect(navigation(page).getByRole("button")).toHaveCount(4);
  await expect(workspace(page, "Library")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Local collection" })).toBeVisible();

  await page.getByRole("button", { name: "Preview Ada – Boris" }).click();
  const preview = page.getByRole("complementary", { name: "Game preview" });
  await preview.getByRole("button", { name: "Next move in preview" }).click();
  await preview.getByRole("button", { name: "Next move in preview" }).click();
  await expect(preview.getByRole("button", { name: "e6", exact: true })).toHaveAttribute("aria-current", "step");
  await preview.getByRole("button", { name: "Open on board" }).click();
  await expect(workspace(page, "Board")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "e6", exact: true })).toHaveAttribute("aria-current", "step");
  await expect(page.getByRole("region", { name: "Primary engine" })).toBeVisible();

  await workspace(page, "Library").click();
  await page.getByRole("button", { name: "Players", exact: true }).click();
  await page.getByRole("button", { name: "Prepare against Ada" }).click();
  await expect(workspace(page, "Preparation")).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Build preparation", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Preparation", exact: true })).toBeVisible();
  await expect(page.getByLabel("Preparation report")).toContainText("Ada · 2 games");

  await workspace(page, "Repertoire").click();
  await page.getByRole("button", { name: "New study", exact: true }).click();
  await page.getByRole("textbox", { name: "Study name" }).fill("French Defence");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("combobox", { name: "Study side" }).selectOption("white");
  await page.getByRole("button", { name: "Black", exact: true }).click();
  await expect(page.getByText("No black studies")).toBeVisible();
  await page.getByRole("button", { name: "White", exact: true }).click();
  await expect(page.getByRole("region", { name: "Repertoire chapters" })).toBeVisible();

  await workspace(page, "Board").click();
  await expect(page.getByRole("button", { name: "e6", exact: true })).toHaveAttribute("aria-current", "step");
  await page.getByRole("button", { name: "Add to study…" }).click();
  await page.getByRole("textbox", { name: "Chapter name" }).fill("Winawer starting point");
  await page.getByRole("button", { name: "Add chapter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Winawer starting point", exact: true })).toBeVisible();
  await workspace(page, "Repertoire").click();
  await expect(page.getByRole("button", { name: "Winawer starting point", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Winawer starting point", exact: true })).toBeVisible();
});

test("database shortcuts and folders survive a reload without replacing the board", async ({ page }) => {
  await importGames(page);
  await page.getByRole("row", { name: "Open Ada – Boris" }).click();
  await page.getByRole("button", { name: "Next move", exact: true }).click();
  await page.getByRole("button", { name: "All databases", exact: true }).click();
  const card = page.locator('summary[aria-label="Actions for Local collection"]');
  await card.click();
  await page.getByRole("button", { name: "Pin database" }).click();
  await card.click();
  page.once("dialog", dialog => dialog.accept("Reference"));
  await page.getByRole("button", { name: "Move to folder…" }).click();
  await expect(page.getByRole("heading", { name: "Reference" })).toBeVisible();
  await page.getByRole("button", { name: "My games 0 games" }).click();
  await expect(page.getByRole("heading", { name: "My games", exact: true })).toBeVisible();
  await workspace(page, "Board").click();
  await expect(page.getByRole("button", { name: "1. e4", exact: true })).toHaveAttribute("aria-current", "step");
  await page.reload();
  await page.getByRole("button", { name: "All databases", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Reference" })).toBeVisible();
  await page.locator(".fb-sidebar").getByRole("button", { name: "Local collection 2" }).click();
  await expect(page.getByRole("row", { name: "Open Ada – Boris" })).toBeVisible();
});

test("the board menu closes on Escape and the responsive sidebar opens on demand", async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 900 });
  await page.goto("./");
  await expect(navigation(page)).toBeHidden();
  await page.getByRole("button", { name: "Menu", exact: false }).click();
  await expect(workspace(page, "Board")).toHaveAttribute("aria-current", "page");
  await workspace(page, "Board").click();
  await expect(navigation(page)).toBeHidden();

  await more(page).click();
  const setup = page.getByRole("button", { name: "Set position", exact: true });
  await expect(setup).toBeEnabled();
  await setup.focus();
  await page.keyboard.press("Escape");
  await expect(setup).toBeHidden();
  await expect(more(page)).toBeFocused();
});

test("reference games and a local engine stay accessible from the same board", async ({ page }) => {
  await page.route("**/engines/stockfish-18-lite-single.js", route => route.fulfill({
    contentType: "application/javascript",
    body: `
      self.onmessage = ({data}) => {
        if (data === 'uci') postMessage('uciok');
        if (data === 'isready') postMessage('readyok');
        if (data.startsWith('go ')) {
          postMessage('info depth 8 multipv 1 score cp 12 pv e2e4 e7e6 d2d4');
          postMessage('bestmove e2e4');
        }
      };
    `,
  }));
  await importGames(page);
  await page.getByRole("row", { name: "Open Ada – Boris" }).click();
  const engine = page.getByRole("region", { name: "Primary engine" });
  await engine.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(engine.getByRole("button", { name: "1. e4", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Explore", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Recent reference games" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Reference database" })).toBeVisible();
  await expect(engine.getByRole("button", { name: "1. e4", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Show games with this position", exact: true }).click();
  await expect(workspace(page, "Library")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Exact position · transpositions included")).toBeVisible();
  await expect(page.getByRole("row", { name: "Open Ada – Boris" })).toBeVisible();
});

test("an existing repertoire PGN can become chapters and the library offers event crosstables", async ({ page }) => {
  await importGames(page);
  await page.getByRole("button", { name: "Events", exact: true }).click();
  await page.getByRole("button", { name: "Crosstable for Freebase Preview" }).click();
  await expect(page.getByRole("button", { name: "Crosstable", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Replay Ada against Boris/ }).first()).toBeVisible();
  await workspace(page, "Repertoire").click();
  await page.getByRole("button", { name: "New study", exact: true }).click();
  await page.getByRole("textbox", { name: "Study name" }).fill("Imported repertoire");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByLabel("Import PGN chapters").setInputFiles({
    name: "Opening lines.pgn", mimeType: "application/x-chess-pgn", buffer: Buffer.from(games),
  });
  await expect(page.getByRole("button", { name: "Freebase Preview", exact: true })).toHaveCount(2);
  await expect(page.getByRole("button", { name: /Imported repertoire 2 chapters/ })).toBeVisible();
});

test("a ChessBase archive opens as a searchable local collection", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "New game", exact: true })).toBeEnabled();
  await page.locator("input[type=file]").first().setInputFiles("tests/fixtures/fixture.cbv");
  await expect(page.getByRole("heading", { name: "fixture", exact: true })).toBeVisible();
  await expect(page.locator(".fb-game-table tbody tr").first()).toBeVisible();
  await page.locator(".fb-game-table tbody tr").first().click();
  await expect(workspace(page, "Board")).toHaveAttribute("aria-current", "page");
  await expect(page.getByLabel("Game notation").locator(".fb-move").first()).toBeVisible();
});

test("the board names a chapter on first save and opens its exact study", async ({ page }) => {
  await page.goto("./");
  await workspace(page, "Repertoire").click();
  await page.getByRole("button", { name: "New study", exact: true }).click();
  await page.getByRole("textbox", { name: "Study name" }).fill("Test2");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("button", { name: "New chapter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Untitled chapter" })).toBeVisible();
  await expect(page.getByText("Unsaved draft", { exact: true })).toBeVisible();
  const studyLink = page.getByRole("button", { name: "Test2", exact: true });
  await expect(studyLink).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Chapter", exact: true })).toHaveCount(0);

  await more(page).click();
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByRole("textbox", { name: "PGN text" }).fill("1. e4 e6 2. d4 d5 *");
  await page.getByRole("button", { name: "Open as game" }).click();
  await studyLink.click();
  await expect(page.getByRole("region", { name: "Repertoire chapters" })).toContainText("Test2");
  await expect(page.getByRole("region", { name: "Repertoire chapters" })).toContainText("Add a chapter");
  await workspace(page, "Board").click();
  await expect(page.getByRole("button", { name: "1. e4", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Save chapter…", exact: true }).click();
  const saveDialog = page.getByRole("dialog", { name: "Save chapter" });
  await expect(saveDialog).toContainText("Test2");
  const name = saveDialog.getByRole("textbox", { name: "Chapter name" });
  await expect(name).toHaveValue("");
  await name.fill("French Defence");
  await saveDialog.getByRole("button", { name: "Save chapter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "French Defence" })).toBeVisible();
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Add comment" }).click();
  await page.getByRole("textbox", { name: "Comment" }).fill("Prepare the center.");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "French Defence" })).toBeVisible();
  await expect(page.getByText("Prepare the center.", { exact: true })).toBeVisible();

  await studyLink.click();
  await expect(page.getByRole("region", { name: "Repertoire chapters" }).getByRole("button", { name: "French Defence", exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "French Defence", exact: true }).click();
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
});
