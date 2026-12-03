import { expect, test, type Page } from "@playwright/test";

const games = [
  ["Ann", "Opponent", "1-0", "2020.01.01", "C00", "e4 e6 2.d3 d5"],
  ["A. Example", "Opponent", "1/2-1/2", "2024.??.??", "C00", "e4 e6 2.d3 d5"],
  ["Ann", "Opponent", "*", "????.??.??", "", "e4 c6 2.d3 d5"],
  ["Opponent", "Ann", "0-1", "2022.01.01", "B20", "e4 c5 2.Nf3 d6"],
  ["Opponent", "Ann", "1-0", "2025.01.01", "B20", "e4 c5 2.Nf3 Nc6"],
  ["Anna", "Opponent", "1-0", "2025.01.01", "C00", "e4 e6"],
].map(([w, b, result, date, eco, moves], i) => `[Event "Study ${i}"]\n[White "${w}"]\n[Black "${b}"]\n[WhiteElo "2450"]\n[BlackElo "2500"]\n[Date "${date}"]\n[ECO "${eco}"]\n1.${moves} ${result}`).join("\n\n");

async function seed(page: Page, bulk: boolean) {
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toBeVisible();
  return page.evaluate(async ({ text, bulk }) => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts"), client = new DatabaseClient();
    try {
      const library = await client.request("create", { name: "Preparation games" });
      await client.request("import", { db: library.id, text, bulk });
      localStorage.setItem("freebase.active", library.id);
      return library.id as string;
    } finally { client.close(); }
  }, { text: games, bulk });
}

for (const bulk of [false, true]) {
  test(`missing ECO tags produce recognizable openings and exact game links (${bulk ? "native" : "row"})`, async ({ page }) => {
    await page.goto("./");
    const result = await page.evaluate(async ({ bulk }) => {
      const base = "/freebase/src/", { DatabaseClient } = await import(base + "database.ts");
      const { preparationDrilldown } = await import(base + "preparation.ts");
      const { START, parseGame, mainline } = await import(base + "model.ts");
      const client = new DatabaseClient();
      try {
        const lib = await client.request("create", { name: "No ECO tags" });
        const text = [
          '[White "Shulman, Yuri"]\n[Date "2020.01.01"]\n1.e4 e6 (1...c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6) 2.d4 d5 1-0',
          '[White "Shulman, Yuri"]\n[Date "2024.01.01"]\n1.d4 e6 2.e4 d5 1/2-1/2',
          '[White "Shulman, Yuri"]\n[ECO "?"]\n1.e4 c6 2.d4 d5 *',
          '[Black "Shulman, Yuri"]\n1.e4 c5 2.Nf3 d6 0-1',
          '[White "Shulman, Yuri"]\n[FEN "7k/8/8/8/8/8/8/K7 w - - 0 1"]\n1.Kb1 *',
        ].join("\n\n");
        await client.request("import", { db: lib.id, text, bulk });
        const search = { playerNames: ["Shulman, Yuri"], playerColor: "both" }, args = { db: lib.id, search, splitYear: 2023 };
        const report = await client.request("preparation", args);
        const french = report.rows.find((r: any) => r.name.includes("French"));
        const query = preparationDrilldown(search, 2023, french);
        const list = await client.request("query", { db: lib.id, search: query });
        const tree = await client.request("tree", { db: lib.id, search: query, fen: START });
        const position = mainline(parseGame("1.d4 e6 2.e4 d5 *")).at(-1).fen;
        const transpositions = await client.request("query", { db: lib.id, search: { ...query, position } });
        const periods = [];
        for (const period of ["earlier", "recent"]) periods.push((await client.request("query", { db: lib.id, search: preparationDrilldown(search, 2023, french, period) })).count);
        const original = await client.request("get", { id: list.rows[0].id });
        await client.request("save", { db: lib.id, id: original.id, revision: original.revision, pgn: '[White "Shulman, Yuri"]\n1.e4 c6 2.d4 d5 *' });
        const afterEdit = await client.request("preparation", args);
        const afterEditList = await client.request("query", { db: lib.id, search: query });
        localStorage.setItem("freebase.active", lib.id);
        localStorage.setItem("freebase.preparation.v1", JSON.stringify({ mode: "player", player: "Shulman, Yuri" }));
        return { report, count: list.count, tree: tree.total, transpositions: transpositions.count, periods, header: original.headers.ECO, afterEdit, afterEditCount: afterEditList.count };
      } finally { client.close(); }
    }, { bulk });
    expect(result.report.games).toBe(5);
    expect(result.report.inferred).toBe(4);
    expect(result.report.rows.filter((r: any) => r.eco === "Unclassified")[0].periods.all.games).toBe(1);
    expect(result.report.rows.find((r: any) => r.name.includes("French")).periods.all.games).toBe(2);
    expect(result.report.rows.find((r: any) => r.name.includes("Caro-Kann"))).toBeTruthy();
    expect(result.report.rows.find((r: any) => r.name.includes("Sicilian")).color).toBe("black");
    expect([result.count, result.tree, result.transpositions]).toEqual([2, 2, 2]);
    expect(result.periods).toEqual([1, 1]);
    expect(result.header).toBeUndefined();
    expect(result.afterEdit.rows.find((r: any) => r.name.includes("Caro-Kann")).periods.all.games).toBe(2);
    expect(result.afterEditCount).toBe(1);
    await page.reload();
    await page.getByRole("button", { name: "Preparation", exact: true }).click();
    await page.getByRole("button", { name: "Build preparation", exact: true }).click();
    const report = page.getByLabel("Preparation report", { exact: true });
    await expect(report).toContainText("4 games identified from their moves");
    const caro = report.locator("tbody tr").filter({ hasText: "Caro-Kann" });
    await caro.locator("th button").click();
    await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(2);
  });

  test(`preparation counts, period drilldowns and transpositions agree (${bulk ? "native" : "row"})`, async ({ page }) => {
    const id = await seed(page, bulk);
    const result = await page.evaluate(async ({ id, bulk }) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const { preparationDrilldown } = await import(base + "preparation.ts");
      const { parseGame, mainline } = await import(base + "model.ts");
      const client = new DatabaseClient();
      try {
        const search = { playerNames: ["ann", "A. Example"], playerColor: "both" };
        const report = await client.request("preparation", { db: id, search, splitYear: 2023 });
        const choices = await client.request("players", { db: id, text: " aN " });
        const absent = await client.request("players", { db: id, text: "Does not exist" });
        const checks = [];
        for (const row of report.rows) for (const period of ["all", "earlier", "recent"]) {
          const query = preparationDrilldown(search, 2023, row, period);
          const list = await client.request("query", { db: id, search: query });
          checks.push([row.periods[period].games, list.count]);
        }
        const dated = await client.request("preparation", { db: id, splitYear: 2023, search: { ...search, yearFrom: 2024, yearTo: 2024 } });
        const rated = await client.request("preparation", { db: id, splitYear: 2023, search: { ...search, whiteMin: 2600 } });
        const lib = await client.request("create", { name: "Transpositions without ECO" });
        await client.request("import", { db: lib.id, bulk, text: '[White "A"]\n1.Nf3 d5 2.d4 Nf6 *\n\n[White "B"]\n1.d4 Nf6 2.Nf3 d5 *\n\n[White "C"]\n1.e4 e5 *' });
        const line = parseGame("1.Nf3 d5 2.d4 Nf6 *"), position = mainline(line).at(-1).fen;
        const transposed = await client.request("preparation", { db: lib.id, splitYear: 2023, search: { position } });
        const unclassified = await client.request("query", { db: lib.id, search: { position, ecoGroup: "Unclassified" } });
        // Reports use the active catalog after deletion, not stale cached counts.
        const rows = await client.request("query", { db: id, search: { playerNames: ["ann"], playerColor: "black" } });
        await client.request("deleteGames", { db: id, ids: [rows.rows[0].id] });
        const afterDelete = await client.request("preparation", { db: id, search, splitYear: 2023 });
        const afterDeleteChoices = await client.request("players", { db: id, text: "Ann" });
        return { report, checks, dated: dated.games, rated: rated.games, transposed: transposed.games, unclassified: unclassified.count, afterDelete: afterDelete.games, choices, absent, afterDeleteChoices };
      } finally { client.close(); }
    }, { id, bulk });
    expect(result.report.games).toBe(5);
    for (const [reported, actual] of result.checks) expect(reported).toBe(actual);
    expect(result.dated).toBe(1);
    expect(result.rated).toBe(0);
    expect(result.transposed).toBe(2);
    expect(result.unclassified).toBe(2);
    expect(result.afterDelete).toBe(4);
    expect(result.choices).toEqual({ total: 2, players: [{ name: "Ann", white: 2, black: 2 }, { name: "Anna", white: 1, black: 0 }] });
    expect(result.absent).toEqual({ total: 0, players: [] });
    expect(result.afterDeleteChoices.players[0]).toEqual({ name: "Ann", white: 2, black: 1 });
  });

  test(`player preparation links aliases, reference frequencies, games and board exploration (${bulk ? "native" : "row"})`, async ({ page }) => {
    const id = await seed(page, bulk);
    await page.reload();
    await page.getByRole("button", { name: "Players", exact: true }).click();
    await page.getByRole("button", { name: "Prepare against Ann", exact: true }).click();
    const panel = page.locator(".fb-preparation"), report = panel.getByLabel("Preparation report", { exact: true });
    await expect(panel.getByLabel("Player name", { exact: true })).toHaveValue("Ann");
    await panel.getByLabel("Compare from year", { exact: true }).fill("2023");
    await panel.locator(".fb-prep-options summary").click();
    await panel.getByLabel("Other names for this player", { exact: false }).fill("A. Example");
    await panel.getByLabel("Reference database", { exact: true }).selectOption(id);
    await panel.getByRole("button", { name: "Build preparation", exact: true }).click();
    await expect(report).toContainText("Ann · 5 games");
    const french = report.locator("tbody tr").filter({ hasText: "C00" });
    await expect(french).toContainText("75.0%");
    await expect(french).toContainText("66.7%");
    await expect(french).toContainText("50.0%"); // reference includes Anna's French
    const sicilian = report.locator("tbody tr").filter({ hasText: "B20" });
    await expect(sicilian).toContainText("Black");
    await expect(sicilian).toContainText("50.0%");
    await french.locator("td").nth(2).getByRole("button").click(); // earlier period
    await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(1);
    await expect(page.locator(".fb-game-table tbody")).toContainText("2020.01.01");
    await french.getByRole("button", { name: "Latest game", exact: true }).click();
    await expect(page.getByLabel("Game notation")).toContainText("d3");
    await expect(page.locator(".fb-game .fb-section-head")).toContainText("Study 1");
    await expect(report).toContainText("Ann · 5 games");
    await report.getByRole("button", { name: "Show all report games", exact: true }).click();
    await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(5);
    await report.getByRole("button", { name: "Explore moves on board", exact: true }).click();
    await expect(page.getByRole("button", { name: "Database tree", exact: true })).toHaveClass(/active/);
    await page.getByRole("button", { name: "Preparation", exact: true }).click();
    await expect(report).toContainText("Ann · 5 games");
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    const presets = page.locator(".fb-saved-searches");
    await presets.locator("summary").click();
    await presets.getByLabel("Search name", { exact: true }).fill("Ann preparation");
    await presets.getByRole("button", { name: "Save current search", exact: true }).click();
    await panel.getByLabel("Report", { exact: true }).selectOption("opening");
    await expect(panel.locator(".fb-prep-stale")).toBeVisible();
    await panel.getByRole("button", { name: "Refresh preparation", exact: true }).click();
    await expect(report).toContainText("Opening history · 6 games");
    // Form choices and reviewed aliases survive a reload.
    await page.reload();
    await page.getByRole("button", { name: "Preparation", exact: true }).click();
    await expect(panel.getByLabel("Report", { exact: true })).toHaveValue("opening");
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await presets.locator("summary").click();
    await presets.getByLabel("Saved search", { exact: true }).selectOption("Ann preparation");
    await presets.getByRole("button", { name: "Load search", exact: true }).click();
    await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(5);
  });

  test(`selecting a player carries into preparation and its picker searches the whole database (${bulk ? "native" : "row"})`, async ({ page }) => {
    await seed(page, bulk);
    await page.reload();
    await page.getByRole("button", { name: "Players", exact: true }).click();
    const stats = page.locator(".fb-statistics");
    await stats.getByRole("button", { name: "Anna", exact: true }).click();
    await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(1);
    await page.getByRole("button", { name: "Preparation", exact: true }).click();
    const panel = page.locator(".fb-preparation"), input = panel.getByRole("combobox", { name: "Player name", exact: true });
    await expect(input).toHaveValue("Anna");
    await input.fill("an");
    await expect(panel.getByRole("option", { name: "Ann 4 games · 2 White / 2 Black", exact: true })).toBeVisible();
    // Keyboard navigation chooses a real name, without submitting partial text.
    await input.press("ArrowDown");
    await input.press("Enter");
    await expect(input).toHaveValue("Anna");
    await expect(panel.getByLabel("Preparation report", { exact: true })).toHaveCount(0);
    await input.fill("ann");
    await panel.getByRole("option", { name: "Ann 4 games · 2 White / 2 Black", exact: true }).click();
    await expect(input).toHaveValue("Ann");
    await expect(input).toHaveAttribute("aria-expanded", "false");
    await panel.getByRole("button", { name: "Build preparation", exact: true }).click();
    await expect(panel.getByLabel("Preparation report", { exact: true })).toContainText("Ann · 4 games");
    await input.fill("Missing surname");
    await expect(panel.getByRole("status")).toContainText("No matching players");
    await input.press("Escape");
    await expect(input).toHaveAttribute("aria-expanded", "false");
  });
}

test("Preparation public workflow imports games and compares opening periods", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByLabel("PGN text").fill(games);
  await page.getByRole("button", { name: "Import into database", exact: true }).click();
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(6);
  await page.getByRole("button", { name: "Preparation", exact: true }).click();
  const panel = page.locator(".fb-preparation");
  const player = panel.getByRole("combobox", { name: "Player name", exact: true });
  await player.fill("Ann");
  await panel.getByRole("option", { name: "Ann 4 games · 2 White / 2 Black", exact: true }).click();
  await panel.getByRole("button", { name: "Build preparation", exact: true }).click();
  await expect(panel.getByLabel("Preparation report", { exact: true })).toContainText("Ann · 4 games");
  await panel.getByLabel("Report", { exact: true }).selectOption("opening");
  await panel.getByLabel("Compare from year", { exact: true }).fill("2023");
  await panel.getByRole("button", { name: "Refresh preparation", exact: true }).click();
  await expect(panel.getByLabel("Preparation report", { exact: true })).toContainText("Opening history · 6 games");
  await panel.getByRole("button", { name: "Show all report games", exact: true }).click();
  await expect(page.locator(".fb-game-table tbody tr")).toHaveCount(6);
});
