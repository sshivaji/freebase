import { test, expect, type Page } from "@playwright/test";
import path from "node:path";

test("bulk pages, mixed encodings and pass variations remain searchable", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const { parseGame, START } = await import(base + "model.ts");
    const client = new DatabaseClient();
    try {
      const library = await client.request("create", {
        name: "Reference regression",
      });
      const line = "1.e4 e5 2.Nf3 (2.Bc4 -- 3.Qh5 Nc6) Nc6 *";
      const games = Array.from(
        { length: 150 },
        (_, i) => `[Event "Reference ${i}"]\n[White "José"]\n${line}\n\n`,
      );
      const legacy = Uint8Array.from(
        '[Event "Legacy"]\n[White "Müller"]\n1.d4 {\x93idea\x94} d5 *',
        (c) => c.charCodeAt(0),
      );
      const file = new File([games.join(""), legacy], "mixed.pgn");
      const imported = await client.request("import", {
        db: library.id,
        files: [file],
        skipDuplicates: true,
      });
      const args = { db: library.id, offset: 75, limit: 10 };
      const page = await client.request("query", { ...args, search: {} });
      const positioned = await client.request("query", {
        ...args,
        search: { position: START },
      });
      const fen = parseGame(line).nodes.find((n: any) => n.san === "--")!.fen;
      const passes = await client.request("query", {
        ...args,
        search: { position: fen },
      });
      const tree = await client.request("tree", { db: library.id, fen });
      const names = await client.request("query", {
        ...args,
        offset: 0,
        search: { white: "Müller" },
      });
      const again = await client.request("import", {
        db: library.id,
        files: [file],
        skipDuplicates: true,
      });
      return { imported, page, positioned, passes, tree, names, again };
    } finally {
      client.close();
    }
  });
  expect(result.imported).toMatchObject({
    imported: 151,
    rejectedCount: 0,
    legacyEncodingGames: 1,
  });
  const titles = Array.from({ length: 10 }, (_, i) => `Reference ${75 + i}`);
  for (const found of [result.page, result.positioned, result.passes])
    expect(found.rows.map((r: any) => r.headers.Event)).toEqual(titles);
  expect(result.page.count).toBe(151);
  expect(result.passes.count).toBe(150);
  expect(result.tree.total).toBe(150);
  expect(result.tree.moves).toEqual([]); // annotation-only positions are not played-game statistics
  expect(result.names.count).toBe(1);
  expect(result.again).toMatchObject({ imported: 0, skipped: 151 });
});

test("native batches, mixed encodings and pass variations remain searchable", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const { parseGame, START } = await import(base + "model.ts");
    const client = new DatabaseClient();
    try {
      const library = await client.request("create", {
        name: "Reference regression",
      });
      const line = "1.e4 e5 2.Nf3 (2.Bc4 -- 3.Qh5 Nc6) Nc6 *";
      const games = Array.from(
        { length: 150 },
        (_, i) => `[Event "Reference ${i}"]\n[White "José"]\n${line}\n\n`,
      );
      const legacy = Uint8Array.from(
        '[Event "Legacy"]\n[White "Müller"]\n1.d4 {\x93idea\x94} d5 *',
        (c) => c.charCodeAt(0),
      );
      const file = new File([games.join(""), legacy], "mixed.pgn");
      const imported = await client.request("import", {
        db: library.id,
        files: [file],
        skipDuplicates: true,
        bulk: true,
      });
      const args = { db: library.id, offset: 75, limit: 10 };
      const page = await client.request("query", { ...args, search: {} });
      const positioned = await client.request("query", {
        ...args,
        search: { position: START },
      });
      const fen = parseGame(line).nodes.find((n: any) => n.san === "--")!.fen;
      const passes = await client.request("query", {
        ...args,
        search: { position: fen },
      });
      const tree = await client.request("tree", { db: library.id, fen });
      const names = await client.request("query", {
        ...args,
        offset: 0,
        search: { white: "Müller" },
      });
      const again = await client.request("import", {
        db: library.id,
        files: [file],
        skipDuplicates: true,
        bulk: true,
      });
      const exported = await (
        await client.request("export", { db: library.id })
      ).text();
      return {
        imported,
        page,
        positioned,
        passes,
        tree,
        names,
        again,
        exported,
      };
    } finally {
      client.close();
    }
  });
  expect(result.imported).toMatchObject({
    imported: 151,
    rejectedCount: 0,
    legacyEncodingGames: 1,
  });
  const titles = Array.from({ length: 10 }, (_, i) => `Reference ${75 + i}`);
  for (const found of [result.page, result.positioned, result.passes])
    expect(found.rows.map((r: any) => r.headers.Event)).toEqual(titles);
  expect(result.page.count).toBe(151);
  expect(result.passes.count).toBe(150);
  expect(result.tree.total).toBe(150);
  expect(result.tree.moves).toEqual([]); // annotation-only positions are not played-game statistics
  expect(result.names.count).toBe(1);
  expect(result.again).toMatchObject({ imported: 0, skipped: 151 });
  expect(result.exported).toContain("Müller");
  expect(result.exported).toContain("José");
  expect(result.exported).toContain("“idea”");
  expect(result.exported).not.toContain("\ufffd");
});

const fixture =
  '[Event "Review A"]\n[White "Alpha"]\n[Black "Beta"]\n[Result "*"]\n\n1. e4 {Original [%eval 0.2]} e5 2. Nf3 (2. Bc4 $1 Nc6) Nc6 *\n\n[Event "Review B"]\n[White "Gamma"]\n[Black "Delta"]\n[Result "*"]\n1. d4 d5 *';
async function importFixture(page: Page) {
  await page.goto("./");
  await expect(
    page.getByRole("button", { name: "＋ Open database" }),
  ).toBeEnabled();
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "review.pgn",
      mimeType: "application/x-chess-pgn",
      buffer: Buffer.from(fixture),
    });
  await expect(page.getByRole("status")).toContainText("2 games imported");
}
async function openAlpha(page: Page) {
  await page
    .locator(".fb-game-table")
    .getByRole("button", { name: "Alpha", exact: true })
    .click();
}

test("local import, variation replay, indexed position search, transfer and export", async ({
  page,
}) => {
  const backend: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) backend.push(r.url());
  });
  await importFixture(page);
  await openAlpha(page);
  await page.getByRole("button", { name: "2. Nf3", exact: true }).click();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".fb-navigation")).toContainText("1… e5");
  await expect(page.locator(".fb-branches")).toContainText("♗c4");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".fb-navigation")).toContainText("2. ♘f3");
  await page.keyboard.press("ArrowLeft");
  await page
    .locator(".fb-branches")
    .getByRole("button", { name: "Bc4" })
    .click();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".fb-navigation")).toContainText("2. ♗c4");
  await page
    .getByRole("button", { name: "This position", exact: true })
    .click();
  await expect(page.locator(".fb-games-head")).toContainText("1 of 2");
  await page.getByRole("button", { name: "Clear filters ×" }).click();
  await page.getByRole("checkbox", { name: "Select Alpha – Beta" }).check();
  await page.locator(".fb-games-head summary").click();
  await page.getByRole("button", { name: "Copy selected games" }).click();
  await page.getByRole("button", { name: "New database", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Database name" })
    .fill("Destination");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.locator(".fb-games-head summary").click();
  await page
    .getByRole("button", { name: "Paste games (1)", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("1 games imported");
  const downloaded = page.waitForEvent("download");
  await page.locator(".fb-games-head summary").click();
  await page.getByRole("button", { name: "Export entire database" }).click();
  const download = await downloaded;
  const stream = await download.createReadStream();
  const parts: Buffer[] = [];
  for await (const p of stream!) parts.push(p);
  const text = Buffer.concat(parts).toString();
  expect(text).toContain("Original [%eval 0.2]");
  expect(text).toContain("(2. Bc4 $1 Nc6)");
  await page.reload();
  await expect(page.locator(".fb-db.active")).toContainText("Destination");
  await expect(page.locator(".fb-game-table")).toContainText("Alpha");
  expect(backend).toEqual([]);
});

test("real browser Stockfish analysis and checkpointed game annotations", async ({
  page,
}) => {
  await importFixture(page);
  await openAlpha(page);
  await page
    .getByRole("button", { name: "Start analysis", exact: true })
    .click();
  await expect(page.locator(".fb-pv").first()).toBeVisible({ timeout: 45000 });
  await expect(page.locator(".fb-pv").first()).toContainText("depth");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.locator(".fb-pv")).toHaveCount(0);
  await expect(page.locator(".fb-engine")).toContainText("Engine is off");
  await page.getByRole("button", { name: "Analyze whole game…" }).click();
  await page.getByLabel("Depth per position").fill("5");
  await page.getByRole("button", { name: "Analyze and save" }).click();
  await expect(page.getByRole("status")).toContainText("Analysis saved", {
    timeout: 45000,
  });
  await page.locator(".fb-toolbar summary").click();
  const event = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export current game", exact: true })
    .click();
  const stream = await (await event).createReadStream();
  const parts: Buffer[] = [];
  for await (const p of stream!) parts.push(p);
  const text = Buffer.concat(parts).toString();
  expect(text).toContain("[%eval");
  expect(text).toContain("Original");
  expect(text).toContain("Bc4");
});

test("promotion choices and typing do not trigger board navigation", async ({
  page,
}) => {
  await page.goto("./");
  await expect(
    page.getByRole("button", { name: "＋ Open database" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Set position", exact: true }).click();
  await page.locator("summary", { hasText: "Paste FEN" }).click();
  await page
    .getByRole("textbox", { name: "FEN", exact: true })
    .fill("7k/P7/8/8/8/8/8/7K w - - 0 1");
  await page.getByRole("button", { name: "Load FEN", exact: true }).click();
  await page.getByRole("button", { name: "Apply position", exact: true }).click();
  const board = await page.locator(".fb-board").boundingBox();
  expect(board).not.toBeNull();
  const b = board!;
  await page.mouse.click(b.x + b.width / 16, b.y + (b.height * 3) / 16);
  await page.mouse.click(b.x + b.width / 16, b.y + b.height / 16);
  await page.getByRole("button", { name: "Knight", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("a8=♘");
  await page.getByRole("textbox", { name: "Search games" }).fill("Alpha");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".fb-navigation")).toContainText("a8=♘");
});

test("small-screen layout stays within viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await expect(
    page.getByRole("button", { name: "＋ Open database" }),
  ).toBeEnabled();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("ChessBase CBH sidecars and CBV archives convert inside the browser", async ({
  page,
}) => {
  await page.goto("./");
  await expect(
    page.getByRole("button", { name: "＋ Open database" }),
  ).toBeEnabled();
  const files = ["cbh", "cbg", "cbp", "cbt"].map((ext) =>
    path.resolve("tests/fixtures/fixture." + ext),
  );
  await page.locator("input[type=file]").first().setInputFiles(files);
  await expect(page.getByRole("status")).toContainText("1 games imported", {
    timeout: 30000,
  });
  await page
    .locator(".fb-game-table")
    .getByRole("button", { name: "Browser, White", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "1. e4", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "e5", exact: true }),
  ).toBeVisible();
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles(path.resolve("tests/fixtures/fixture.cbv"));
  await expect(page.getByRole("status")).toContainText("1 games imported", {
    timeout: 30000,
  });
  await expect(page.locator(".fb-game-table")).toContainText("Browser, White");
});

test("partial imports report invalid games, duplicate imports do not overwrite annotations", async ({
  page,
}) => {
  await importFixture(page);
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page
    .getByRole("textbox", { name: "PGN text" })
    .fill(fixture + '\n\n[Event "Broken"]\n1. e4 e5 2. Bh6 *');
  await page.getByRole("button", { name: "Import into database" }).click();
  await expect(page.getByRole("status")).toContainText(
    "2 exact duplicates skipped",
  );
  await expect(page.getByRole("status")).toContainText("1 games need review");
  await expect(
    page.getByRole("button", { name: "Download import report" }),
  ).toBeVisible();
  await expect(page.locator(".fb-games-head")).toContainText("2 of 2");
});

test("search indexes follow edits and two browser tabs cannot overwrite each other", async ({
  page,
  context,
}) => {
  await importFixture(page);
  await openAlpha(page);
  const other = await context.newPage();
  await other.goto("./");
  await openAlpha(other);
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Comment", exact: true })
    .fill("First tab update");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText("Game saved");
  await other.getByRole("button", { name: "Add comment", exact: true }).click();
  await other
    .getByRole("textbox", { name: "Comment", exact: true })
    .fill("Stale tab update");
  await other.getByRole("button", { name: "Apply", exact: true }).click();
  await other.getByRole("button", { name: /^Save game/ }).click();
  await expect(other.getByRole("alert")).toContainText(
    "changed in another tab",
  );
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("white", { exact: true }).fill("lph");
  await expect(page.locator(".fb-games-head")).toContainText("1 of 2");
});

test("position search merges transpositions from different move orders", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Try sample games" }).click();
  await expect(page.getByRole("status")).toContainText("3 games imported");
  const row = page
    .locator(".fb-game-table tr")
    .filter({ hasText: "Freebase · transposition A" });
  await row.getByRole("button").first().click();
  await page.getByRole("button", { name: "Last move", exact: true }).click();
  await page
    .getByRole("button", { name: "This position", exact: true })
    .click();
  await expect(page.locator(".fb-games-head")).toContainText("2 of 3");
});

test("Polyglot book opens locally and its moves play on the board", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  const entry = Buffer.alloc(16);
  entry.writeBigUInt64BE(0x463b96181691fc9cn);
  entry.writeUInt16BE((12 << 6) | 28, 8);
  entry.writeUInt16BE(20, 10);
  await page.getByLabel("Open Polyglot book").setInputFiles({
    name: "test.bin",
    mimeType: "application/octet-stream",
    buffer: entry,
  });
  await page
    .locator(".fb-book")
    .getByRole("button", { name: "e4", exact: true })
    .click();
  await expect(page.locator(".fb-navigation")).toContainText("1. e4");
  await page.getByRole("button", { name: "Engine", exact: true }).click();
  await page.getByRole("button", { name: "Opening book", exact: true }).click();
  await expect(page.locator(".fb-book")).toContainText("test.bin");
});

test("batch analysis saves both filtered games", async ({ page }) => {
  await importFixture(page);
  await openAlpha(page);
  await page.getByRole("button", { name: "Analyze whole game…" }).click();
  await page.getByLabel("Games", { exact: true }).selectOption("filter");
  await page.getByLabel("Depth per position").fill("4");
  await page.getByRole("button", { name: "Analyze and save" }).click();
  await expect(page.getByRole("status")).toContainText("Analysis saved", {
    timeout: 45000,
  });
  await page
    .locator(".fb-game-table")
    .getByRole("button", { name: "Gamma", exact: true })
    .click();
  await expect(page.locator(".fb-evaluation")).toBeVisible();
});

test("WASM position indexes stay current after edits, deletes, rebuild and reload", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const { DatabaseClient } = await import(
      "/freebase/src/database.ts" as string
    );
    const { parseGame, START } = await import(
      "/freebase/src/model.ts" as string
    );
    const client = new DatabaseClient();
    try {
      const library = await client.request("create", {
        name: "WASM integrity",
      });
      const pgn =
        '[Event "One"]\n[White "Alpha"]\n[Result "1-0"]\n1.Nf3 (1.d4 d5) Nf6 2.Ng1 Ng8 3.Nf3 1-0\n\n[Event "Two"]\n[White "Beta"]\n[Result "0-1"]\n1.Nf3 d5 0-1';
      await client.request("import", { db: library.id, text: pgn });
      const root = await client.request("tree", { db: library.id, fen: START });
      const d5 = parseGame("1.d4 d5 *").nodes.at(-1).fen;
      const branch = await client.request("query", {
        db: library.id,
        search: { position: d5 },
        offset: 0,
        limit: 50,
      });
      const filtered = await client.request("query", {
        db: library.id,
        search: { position: START, white: "Beta" },
        offset: 0,
        limit: 50,
      });
      const games = await client.request("query", {
        db: library.id,
        search: {},
        offset: 0,
        limit: 50,
      });
      const a = games.rows.find((r: any) => r.headers.White === "Alpha");
      const b = games.rows.find((r: any) => r.headers.White === "Beta");
      await client.request("save", {
        db: library.id,
        id: a.id,
        revision: a.revision,
        pgn: '[White "Alpha"]\n[Result "1/2-1/2"]\n1.e4 e5 1/2-1/2',
      });
      const oldBranch = await client.request("query", {
        db: library.id,
        search: { position: d5 },
        offset: 0,
        limit: 50,
      });
      await client.request("deleteGames", { db: library.id, ids: [b.id] });
      const edited = await client.request("tree", {
        db: library.id,
        fen: START,
      });
      const rebuilt = await client.request("reindex", { db: library.id });
      return {
        id: library.id,
        root,
        branch: branch.count,
        filtered: filtered.count,
        oldBranch: oldBranch.count,
        edited,
        rebuilt,
      };
    } finally {
      client.close();
    }
  });
  expect(result.root.index).toBe("chess_db WASM");
  expect(result.root.total).toBe(2);
  expect(
    result.root.moves.map((m: any) => [m.uci, m.games, m.white, m.black]),
  ).toEqual([["g1f3", 2, 1, 1]]);
  expect(result.branch).toBe(1);
  expect(result.filtered).toBe(1);
  expect(result.oldBranch).toBe(0);
  expect(
    result.edited.moves.map((m: any) => [m.uci, m.games, m.draws]),
  ).toEqual([["e2e4", 1, 1]]);
  expect(result.rebuilt.indexed).toBe(1);
  await page.reload();
  const persisted = await page.evaluate(async (id) => {
    const { DatabaseClient } = await import(
      "/freebase/src/database.ts" as string
    );
    const { START } = await import("/freebase/src/model.ts" as string);
    const client = new DatabaseClient();
    try {
      return await client.request("tree", { db: id, fen: START });
    } finally {
      client.close();
    }
  }, result.id);
  expect(persisted).toEqual(result.edited);
});

test("old IndexedDB databases migrate without losing search and can rebuild through the UI", async ({
  page,
}) => {
  await page.route("**/freebase/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<html>Preparing legacy fixture</html>",
    }),
  );
  await page.goto("./");
  await page.evaluate(async () => {
    const { parseGame, positionKey, nameGrams } = await import(
      "/freebase/src/model.ts" as string
    );
    const pgn =
      '[Event "Old library"]\n[White "Legacy"]\n[Black "Player"]\n[Result "*"]\n1.e4 e5 *';
    const tree = parseGame(pgn),
      db = "legacy";
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("chesswizard-freebase", 2);
      request.onupgradeneeded = () => {
        const database = request.result;
        database.createObjectStore("libraries", { keyPath: "id" }).put({
          id: db,
          name: "Older database",
          created: 1,
          count: 1,
          nextOrder: 1,
        });
        const g = database.createObjectStore("games", { keyPath: "id" });
        g.createIndex("db", "db");
        for (const field of [
          "white",
          "black",
          "date",
          "eco",
          "result",
          "fingerprint",
          "order",
        ])
          g.createIndex(field, ["db", field]);
        g.createIndex("positions", "positions", { multiEntry: true });
        g.createIndex("nameGrams", "nameGrams", { multiEntry: true });
        g.put({
          id: "old-game",
          db,
          pgn,
          headers: tree.headers,
          revision: 1,
          white: "legacy",
          black: "player",
          event: "old library",
          date: "????.??.??",
          eco: "",
          result: "*",
          whiteElo: 0,
          blackElo: 0,
          plies: 2,
          order: 0,
          fingerprint: "fixture",
          nameGrams: nameGrams(db, tree.headers),
          positions: tree.nodes.map((n: any) => db + "|" + positionKey(n.fen)),
        });
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
  });
  await page.unroute("**/freebase/");
  await page.reload();
  await page
    .getByRole("button", { name: "Database tree", exact: true })
    .click();
  await expect(page.locator(".fb-tree")).toContainText("legacy index");
  await expect(page.locator(".fb-tree")).toContainText("1 matching games");
  await page.locator(".fb-games-head summary").click();
  await page
    .getByRole("button", { name: "Rebuild position index", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("1 games indexed");
  await expect(page.locator(".fb-tree")).toContainText("chess_db WASM");
  await page
    .getByRole("button", { name: "This position", exact: true })
    .click();
  await expect(page.locator(".fb-game-table")).toContainText("Legacy");
});

test("cancelled index rebuild keeps all games searchable", async ({ page }) => {
  // Cancel after a committed batch, even when the worker can rebuild all
  // 100 games before the tab receives its first progress message.
  await page.route("**/src/database.worker.ts*", async (route) => {
    const response = await route.fetch(), body = await response.text();
    const boundary = /(progress\(\s*id,\s*`Indexed \$\{indexed\.toLocaleString\(\)\} games`,\s*indexed,\s*library\.count,?\s*\);)\s*await new Promise\(\(resolve\) => setTimeout\(resolve, 0\)\);/g;
    expect(body.match(boundary)).toHaveLength(1);
    await route.fulfill({ response, body: body.replace(boundary,
      "$1 while (!cancelled.has(id)) await new Promise(resolve => setTimeout(resolve, 20));") });
  });
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const { DatabaseClient } = await import(
      "/freebase/src/database.ts" as string
    );
    const { START } = await import("/freebase/src/model.ts" as string);
    const client = new DatabaseClient();
    try {
      const library = await client.request("create", {
        name: "Cancellation test",
      });
      const text = Array.from(
        { length: 100 },
        (_, i) => `[Event "Game ${i}"]\n[Result "*"]\n1.e4 e5 *`,
      ).join("\n\n");
      await client.request("import", { db: library.id, text });
      const task = client.request("reindex", { db: library.id }, () =>
        task.cancel(),
      );
      const stopped = await task;
      const tree = await client.request("tree", { db: library.id, fen: START });
      return { stopped, tree };
    } finally {
      client.close();
    }
  });
  expect(result.stopped.cancelled).toBe(true);
  expect(result.stopped.indexed).toBeGreaterThanOrEqual(25);
  expect(result.stopped.indexed).toBeLessThan(100);
  expect(result.tree.total).toBe(100);
  expect(result.tree.moves[0].games).toBe(100);
});
