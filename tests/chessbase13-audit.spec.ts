import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { parseGame, positionKey, type GameTree } from "../src/model";

// Original synthetic games also opened in the installed ChessBase 13.15.
// These tests need no desktop application or commercial database in CI.
const fixture = "tests/fixtures/chessbase13-audit.pgn";
const text = readFileSync(fixture, "utf8");
const games = text.trim().split(/\n\n(?=\[Event )/);

// Compare every branch, its position and annotations, independent of node IDs
// or PGN formatting. Mainline equality alone missed the original data loss.
function annotationTree(tree: GameTree, id = 0): unknown {
  const node = tree.nodes[id];
  return {
    san: node.san, position: positionKey(node.fen),
    comment: node.comment, before: node.before, nags: node.nags,
    children: node.children.map((child) => annotationTree(tree, child)),
  };
}

async function importFixture(page: Page) {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
  await page.locator("input[type=file]").first().setInputFiles(fixture);
  await expect(page.getByRole("status")).toContainText("7 games imported");
  await expect(page.locator(".fb-games-head")).toContainText("7 of 7");
}

test("ChessBase 13 fixture retains annotations and special moves through UI replay and reload", async ({ page }, info) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: {
    writeText: async (value: string) => { document.documentElement.dataset.auditCopy = value; },
  } }));
  await importFixture(page);
  await page.reload();
  await expect(page.locator(".fb-games-head")).toContainText("7 of 7");
  for (const [i, pgn] of games.entries()) {
    const reference = new Chess();
    reference.loadPgn(pgn);
    await page.locator(".fb-game-table tbody tr").nth(i).getByRole("button").first().click();
    await page.getByRole("button", { name: "Last move", exact: true }).click();
    const more = page.locator("details").filter({ has: page.locator("summary", { hasText: "More ▾" }) });
    if (!(await more.evaluate((e) => (e as HTMLDetailsElement).open))) await more.locator("summary").click();
    await more.getByRole("button", { name: "Copy FEN", exact: true }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.auditCopy)).toBe(reference.fen());
    if (await more.evaluate((e) => (e as HTMLDetailsElement).open)) await more.locator("summary").click();
    await page.getByRole("button", { name: "Copy game", exact: true }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.auditCopy)).toContain(reference.getHeaders().Event);
    const exported = await page.evaluate(() => document.documentElement.dataset.auditCopy!);
    const replay = new Chess();
    replay.loadPgn(exported);
    expect(replay.history()).toEqual(reference.history());
    expect(replay.fen()).toBe(reference.fen());
    if (i === 0) {
      expect(exported).toContain("Main note");
      expect(exported).toContain("Nested note");
      expect(exported).toContain("$1");
      expect(exported).toContain('[AuditTag "Custom header survives"]');
      expect(exported).toMatch(/\(2\. Bc4/);
      expect(exported).toMatch(/\(2\.\.\. Nf6/);
      await page.screenshot({ path: info.outputPath("annotated-game.png") });
    }
  }
});

for (const bulk of [false, true]) test(`ChessBase 13 fixture searches include transpositions and variation positions (${bulk ? "native" : "row"})`, async ({ page }) => {
  await page.goto("./");
  // Build the oracle with independent chess.js mainline replay.
  const transposition = new Chess();
  for (const san of ["d4", "d5", "Nf3", "Nf6", "c4"]) transposition.move(san);
  const variation = new Chess();
  for (const san of ["d4", "d5", "c4", "e6", "Nc3", "Nf6"]) variation.move(san);
  const result = await page.evaluate(async ({ text, bulk, transposition, variation }) => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "ChessBase 13 audit" });
      const imported = await client.request("import", { db: lib.id, text, bulk, skipDuplicates: true });
      const searches = [
        { white: "Audit, Alpha", exactPlayers: true, ignoreColors: true },
        { position: transposition }, { position: variation },
        { scout: '{"white-move":"a8=N"}' },
        { scout: '{"black-move":"a1=Q"}' },
        { scout: '{"pattern":["Nc3"]}' },
        { annotated: true },
      ];
      const counts = [];
      for (const search of searches) counts.push((await client.request("query", { db: lib.id, search, offset: 0, limit: 50 })).count);
      const tree = await client.request("tree", { db: lib.id, fen: transposition });
      const repeated = await client.request("import", { db: lib.id, text, bulk, skipDuplicates: true });
      return { imported, counts, tree, repeated };
    } finally { client.close(); }
  }, { text, bulk, transposition: transposition.fen(), variation: variation.fen() });
  expect(result.imported).toMatchObject({ imported: 7, rejectedCount: 0, skipped: 0 });
  expect(result.counts).toEqual([3, 2, 1, 1, 1, 0, 2]);
  expect(result.tree.total).toBe(2);
  expect(result.tree.moves).toEqual([expect.objectContaining({ san: "e6", games: 2 })]);
  expect(result.repeated).toMatchObject({ imported: 0, skipped: 7 });
});

async function convertNativeFixture(page: Page, format: "cbh" | "cbv") {
  await page.goto("./");
  const extensions = format === "cbv" ? ["cbv"] : ["cbh", "cbg", "cbp", "cbt", "cba"];
  const files = extensions.map((extension) => ({
    name: `native-audit.${extension}`,
    bytes: [...readFileSync(`tests/fixtures/chessbase13/native-audit.${extension}`)],
  }));
  return page.evaluate(async (files) => {
    const base = "/freebase/src/";
    const { convertChessBase } = await import(base + "converters.ts");
    const result = await convertChessBase(files.map((file) => new File([Uint8Array.from(file.bytes)], file.name)), () => {});
    return { pgn: await result.file.text(), warning: result.warning };
  }, files);
}

for (const format of ["cbh", "cbv"] as const) {
  test(`installed ChessBase 13 ${format.toUpperCase()} retains seven mainlines and nested midgame annotations`, async ({ page }) => {
    const result = await convertNativeFixture(page, format);
    expect(result.warning).toContain("7 games written, 0 errors, 0 unsupported records skipped");
    expect(result.warning).toContain("Annotator and other extra ChessBase metadata are not imported");
    const converted = result.pgn.trim().split(/\n\n(?=\[Event )/);
    expect(converted).toHaveLength(7);
    for (const [i, pgn] of converted.entries()) {
      const expected = new Chess(), actual = new Chess();
      expected.loadPgn(games[i]); actual.loadPgn(pgn);
      expect(actual.history()).toEqual(expected.history());
      expect(actual.fen()).toBe(expected.fen());
      expect(annotationTree(parseGame(pgn))).toEqual(annotationTree(parseGame(games[i])));
    }
    expect(converted[0]).toContain("Main note");
    expect(converted[0]).toContain("Nested note");
    expect(converted[0]).toContain("$1");
    expect(converted[0]).toMatch(/\(2\.\.\. Nf6/);
  });

  for (const bulk of [false, true]) test(`installed ChessBase 13 ${format.toUpperCase()} root variation survives import and position search (${bulk ? "native" : "row"})`, async ({ page }) => {
    const result = await convertNativeFixture(page, format);
    const last = result.pgn.trim().split(/\n\n(?=\[Event )/).at(-1)!;
    // ChessBase reopens the saved native game with 1.d4 ... 3...Nf6 intact.
    expect(last).toContain("Variation position");
    expect(annotationTree(parseGame(last))).toEqual(annotationTree(parseGame(games.at(-1)!)));
    const variation = new Chess();
    for (const san of ["d4", "d5", "c4", "e6", "Nc3", "Nf6"]) variation.move(san);
    const stored = await page.evaluate(async ({ pgn, bulk, position }) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const library = await client.request("create", { name: "Converted ChessBase audit" });
        const imported = await client.request("import", { db: library.id, text: pgn, bulk });
        const found = await client.request("query", { db: library.id, search: { position }, offset: 0, limit: 10 });
        const game = found.count === 1 ? await client.request("get", { id: found.rows[0].id }) : undefined;
        return { imported, count: found.count, pgn: game?.pgn };
      } finally { client.close(); }
    }, { pgn: result.pgn, bulk, position: variation.fen() });
    expect(stored.imported).toMatchObject({ imported: 7, rejectedCount: 0 });
    expect(stored.count).toBe(1);
    expect(annotationTree(parseGame(stored.pgn!))).toEqual(annotationTree(parseGame(games.at(-1)!)));
  });

  test(`ChessBase 13 ${format.toUpperCase()} UI import reports metadata omissions and replays the root branch`, async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (value: string) => { document.documentElement.dataset.auditCopy = value; },
    } }));
    await page.goto("./");
    await expect(page.getByRole("button", { name: "＋ Open database", exact: true })).toBeEnabled();
    const extensions = format === "cbv" ? ["cbv"] : ["cbh", "cbg", "cbp", "cbt", "cba"];
    await page.locator("input[type=file]").first().setInputFiles(
      extensions.map((extension) => `tests/fixtures/chessbase13/native-audit.${extension}`),
    );
    await expect(page.getByRole("status")).toContainText("7 games imported");
    await expect(page.getByRole("status")).toContainText("ChessBase metadata is partial");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download import report" }).click();
    const report = JSON.parse(readFileSync((await (await download).path())!, "utf8"));
    expect(report.conversionNote).toContain("Annotator and other extra ChessBase metadata are not imported");
    expect(report.conversionIssues).toBe(false);
    await page.getByRole("button", { name: "Audit, Sideline", exact: true }).click();
    await expect(page.getByRole("button", { name: "1. d4", exact: true })).toBeVisible();
    await expect(page.locator(".fb-notation")).toContainText("Variation position");
    await page.getByLabel("Game notation").getByRole("button", { name: "Nf6", exact: true }).click();
    const variation = new Chess();
    for (const san of ["d4", "d5", "c4", "e6", "Nc3", "Nf6"]) variation.move(san);
    const copyFen = async () => {
      const more = page.locator("details").filter({ has: page.locator("summary", { hasText: "More ▾" }) });
      if (!(await more.evaluate((element) => (element as HTMLDetailsElement).open))) await more.locator("summary").click();
      await more.getByRole("button", { name: "Copy FEN", exact: true }).click();
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.auditCopy)).toBe(variation.fen());
    };
    await copyFen();
    await page.reload();
    await expect(page.locator(".fb-navigation")).toContainText("3… ♘f6");
    await copyFen();
  });
}
