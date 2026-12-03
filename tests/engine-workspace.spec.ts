import { test, expect, type Page } from "@playwright/test";

async function preparedBestMove(page: Page) {
  // A fixed Black continuation makes single-move insertion and origin checks
  // deterministic; the existing workspace checks below also use real engines.
  await page.route("**/engines/stockfish-18-lite-single.js", (route) => route.fulfill({ contentType: "application/javascript", body: `
    self.onmessage = ({data}) => {
      if (data === 'uci') postMessage('uciok');
      if (data === 'isready') postMessage('readyok');
      if (data.startsWith('go ')) {
        postMessage('info depth 6 multipv 1 score cp 10 pv c7c5 g1f3 d7d6');
        postMessage('bestmove c7c5');
      }
    };` }));
  await page.goto("./");
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByLabel("PGN text").fill('[White "Best move"]\n1.e4 {Keep note} e5 2.Nf3 Nc6 *');
  await page.getByRole("button", { name: "Open as game", exact: true }).click();
  const notation = page.getByLabel("Game notation");
  await notation.getByRole("button", { name: "1. e4", exact: true }).click();
  await page.getByRole("button", { name: "Lock position", exact: true }).click();
  const engine = page.getByRole("region", { name: "Primary engine", exact: true });
  await expect(engine.getByRole("button", { name: "Insert best move", exact: true })).toBeDisabled();
  await engine.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(engine).toContainText("Search complete");
  return { engine, notation };
}

test("insert best move respects the locked origin, keeps the cursor and mainline, and saves only one undoable move", async ({ page }) => {
  const { engine, notation } = await preparedBestMove(page);
  await notation.getByRole("button", { name: "2. Nf3", exact: true }).click();
  const cursor = notation.locator('[aria-current="step"]');
  const position = await engine.getAttribute("data-position");
  await engine.getByRole("button", { name: "Insert best move", exact: true }).click();
  await expect(cursor).toHaveAttribute("aria-label", "2. Nf3");
  await expect(engine).toHaveAttribute("data-position", position!);
  await expect(notation.getByRole("button", { name: "1... c5", exact: true })).toBeVisible();
  await expect(notation).not.toContainText("d6");
  await expect(notation).not.toContainText("candidate:");
  await expect(notation).toContainText("Keep note");
  // Repeated insertion is idempotent and does not create another undo step.
  await engine.getByRole("button", { name: "Insert best move", exact: true }).click();
  await expect(notation.getByRole("button", { name: "1... c5", exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(notation.getByRole("button", { name: "1... c5", exact: true })).toHaveCount(0);
  await expect(cursor).toHaveAttribute("aria-label", "2. Nf3");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("button", { name: /^Save game/ })).toHaveText("Save game");
  await page.reload();
  await page.locator(".fb-game-table").getByRole("button", { name: "Best move", exact: true }).click();
  await expect(notation.getByRole("button", { name: "1... c5", exact: true })).toBeVisible();
  await expect(notation).not.toContainText("d6");
  await page.getByRole("button", { name: "Last move", exact: true }).click();
  await expect(cursor).toHaveAttribute("aria-label", "Nc6");
});

test("insert best move rejects a locked origin removed by editing", async ({ page }) => {
  const { engine, notation } = await preparedBestMove(page);
  await page.locator(".fb-annotation-tools summary", { hasText: "Edit moves" }).click();
  await page.getByRole("button", { name: "Delete this move and following", exact: true }).click();
  await engine.getByRole("button", { name: "Insert best move", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("The analyzed position is no longer in this game");
  await expect(notation.locator(".fb-move")).toHaveCount(0);
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
});

test("locked analysis survives replay, inserts at its original node and comparison engines remain independent", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByLabel("PGN text").fill('1.e4 e5 2.Nf3 Nc6 *');
  await page.getByRole("button", { name: "Open as game", exact: true }).click();
  const notation = page.getByLabel("Game notation");
  await notation.getByRole("button", { name: "e5", exact: true }).click();
  await page.getByRole("button", { name: "Lock position", exact: true }).click();
  const primary = page.getByRole("region", { name: "Primary engine", exact: true });
  await primary.getByRole("button", { name: "Settings", exact: true }).click();
  await primary.getByLabel("Depth", { exact: true }).fill("6");
  await primary.getByRole("button", { name: "Start analysis", exact: true }).click();
  await expect(primary).toContainText("Search complete");
  const position = await primary.getAttribute("data-position");
  const first = primary.locator(".fb-pv button").first();
  const move = await first.getAttribute("aria-label");
  await page.getByRole("button", { name: "First move", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
  await expect(primary).toHaveAttribute("data-position", position!);
  await primary.getByRole("button", { name: "Insert best move", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("Starting position");
  await first.click();
  await expect(notation.locator('[aria-current="step"]')).toHaveAttribute("aria-label", move!);
  // If inserted at the starting board by mistake, this would be move 1 rather than move 2.
  await expect(page.locator(".fb-navigation")).toContainText("2.");
  await page.getByRole("button", { name: "Return to position", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("e5");
  await page.getByRole("button", { name: "Compare engines", exact: true }).click();
  const comparison = page.getByRole("region", { name: "Comparison engine", exact: true });
  await comparison.getByRole("button", { name: "Settings", exact: true }).click();
  await comparison.getByLabel("Depth", { exact: true }).fill("6");
  await expect(comparison.getByRole("combobox", { name: "Comparison engine", exact: true })).toHaveValue("berserk");
  await expect(comparison).toContainText("Search complete");
  await expect(primary).toHaveAttribute("data-position", position!);
  await expect(comparison).toHaveAttribute("data-position", position!);
  await comparison.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(primary).toContainText("Search complete");
  await page.getByRole("button", { name: "Follow board", exact: true }).click();
  await page.getByRole("button", { name: "First move", exact: true }).click();
  await expect(primary).not.toHaveAttribute("data-position", position!);
  await page.getByRole("button", { name: "Remove comparison", exact: true }).click();
  await expect(comparison).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("freebase.engine"))).toBe("lite");
});

test('save engine line keeps the displayed board, records its root score and supports undo and PGN export', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button',{name:'Paste PGN',exact:true}).click();
  await page.getByLabel('PGN text').fill('1.e4 {Keep original note} e5 2.Nf3 Nc6 *');
  await page.getByRole('button',{name:'Open as game',exact:true}).click();
  const notation=page.getByLabel('Game notation');
  await notation.getByRole('button',{name:'1... e5',exact:true}).click();
  await page.getByRole('button',{name:'Lock position',exact:true}).click();
  const engine=page.getByRole('region',{name:'Primary engine',exact:true});
  await engine.getByRole('button',{name:'Settings',exact:true}).click();
  await engine.getByLabel('Depth',{exact:true}).fill('6');
  await engine.getByRole('button',{name:'Start analysis',exact:true}).click();
  await expect(engine).toContainText('Search complete');
  await page.getByRole('button',{name:'First move',exact:true}).click();
  const position=await engine.getAttribute('data-position');
  await engine.getByRole('button',{name:'Save engine line 1',exact:true}).click();
  await expect(page.locator('.fb-navigation')).toContainText('Starting position');
  await expect(engine).toHaveAttribute('data-position',position!);
  await expect(notation).toContainText('Stockfish 18 Lite candidate:');
  await expect(notation).toContainText('Keep original note');
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(notation).not.toContainText('Stockfish 18 Lite candidate:');
  await expect(page.locator('.fb-navigation')).toContainText('Starting position');
  await engine.getByRole('button',{name:'Save engine line 2',exact:true}).click();
  await expect(notation).toContainText('at the position before this move');
  await page.getByRole('button',{name:/^Save game/}).click();
  await page.getByText('More ▾',{exact:true}).click();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export current game',exact:true}).click();
  const stream=await (await pending).createReadStream(),chunks:Buffer[]=[];
  for await(const chunk of stream!)chunks.push(chunk);
  const pgn=Buffer.concat(chunks).toString();
  expect(pgn).toContain('Stockfish 18 Lite candidate:');
  expect(pgn).toContain("from White's perspective at the position before this move.");
  expect(pgn).toContain('Keep original note');
});
