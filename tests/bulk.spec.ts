import { test, expect, type Page } from "@playwright/test";

async function holdCommittedImportUntilCancelled(page: Page) {
  // Give the UI an explicit opportunity to send Stop. A fast pipeline can
  // commit every ready batch before its progress event reaches a busy tab.
  await page.route("**/src/bulk-database.ts*", async (route) => {
    const response = await route.fetch(), body = await response.text();
    const boundary = /await yieldTask\(\);\s*time = performance\.now\(\);/g;
    expect(body.match(boundary)).toHaveLength(1);
    await route.fulfill({ response, body: body.replace(boundary,
      "while (!this.stopped(id)) await new Promise(resolve => setTimeout(resolve, 20)); time = performance.now();") });
  });
}

test("native batches support edits, branch indexes, conflicts, copies, deletion and reload", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const { parseGame, START, serializeGame } = await import(base + "model.ts");
    let client = new DatabaseClient();
    const other = new DatabaseClient();
    try {
      const lib = await client.request("create", {
        name: "Native transactions",
      });
      const a =
        '[Event "Study"]\n[White "Alpha"]\n[Black "Beta"]\n[Date "2025.01.02"]\n[WhiteElo "2500"]\n[BlackElo "2400"]\n[ECO "C20"]\n1.e4! {test} e5 2.Nf3 (2.Bc4 $1 Nc6) Nc6 *';
      const b =
        '[Event "Study 2"]\n[White "Gamma"]\n[Black "Delta"]\n[Result "1-0"]\n1.d4 d5 1-0';
      const imported = await client.request("import", {
        db: lib.id,
        text: a + "\n\n" + b,
        bulk: true,
      });
      const query = (search: any = {}) =>
        client.request("query", { db: lib.id, search, offset: 0, limit: 50 });
      const initial = await query(),
        id = initial.rows[0].id;
      const original = await client.request("get", { id });
      await other.request("query", {
        db: lib.id,
        search: {},
        offset: 0,
        limit: 50,
      }); // prime another worker's cache
      const same = await client.request("import", {
        db: lib.id,
        text: a.replace("e4!", "e4 $1"),
        skipDuplicates: true,
      });
      const filters = await query({
        white: "alp",
        black: "be",
        event: "study",
        from: "2025-01-01",
        to: "2025-12-31",
        rating: 2400,
        eco: "C2",
        annotated: true,
      });
      const text = await query({ text: "test" });
      const newPgn =
        '[Event "Edited"]\n[White "Alpha"]\n1.c4 e5 (1...c5) 2.Nc3 *';
      const saved = await client.request("save", {
        db: lib.id,
        id,
        revision: original.revision,
        pgn: newPgn,
      });
      let conflict = "";
      try {
        await other.request("save", {
          db: lib.id,
          id,
          revision: original.revision,
          pgn: a,
        });
      } catch (e) {
        conflict = String(e);
      }
      const currentOther = await other.request("get", { id });
      const oldFen = parseGame(a).nodes.find((n: any) => n.san === "Bc4").fen;
      const newFen = parseGame(newPgn).nodes.find(
        (n: any) => n.san === "c5",
      ).fen;
      const oldMatch = await query({ position: oldFen }),
        newMatch = await query({ position: newFen });
      const root = await client.request("tree", { db: lib.id, fen: START });
      const branch = await client.request("tree", { db: lib.id, fen: newFen });
      const copy = await client.request("save", { db: lib.id, pgn: saved.pgn });
      const duplicates = await client.request("duplicates", { db: lib.id });
      const exported = await (
        await client.request("export", { db: lib.id, ids: [id] })
      ).text();
      const removed = await client.request("deleteGames", {
        db: lib.id,
        ids: [copy.id, copy.id, initial.rows[1].id],
      });
      const reindex = await client.request("reindex", { db: lib.id });
      client.close();
      client = new DatabaseClient();
      const reopened = await query(),
        record = await client.request("get", { id });
      const stats = await client.request("stats", { db: lib.id });
      return {
        imported,
        same,
        filterCount: filters.count,
        textCount: text.count,
        saved,
        conflict,
        currentOther,
        oldCount: oldMatch.count,
        newCount: newMatch.count,
        root,
        branch,
        duplicates,
        exported,
        canonical: serializeGame(parseGame(exported)),
        removed,
        reindex,
        reopened,
        record,
        stats,
      };
    } finally {
      client.close();
      other.close();
    }
  });
  expect(result.imported.imported).toBe(2);
  expect(result.same).toMatchObject({ imported: 0, skipped: 1 });
  expect(result.filterCount).toBe(1);
  expect(result.textCount).toBe(1);
  expect(result.saved.revision).toBe(2);
  expect(result.currentOther.headers.Event).toBe("Edited");
  expect(result.conflict).toContain("changed in another tab");
  expect(result.oldCount).toBe(0);
  expect(result.newCount).toBe(1);
  expect(result.root.total).toBe(2);
  expect(result.root.moves.map((m: any) => m.san).sort()).toEqual(["c4", "d4"]);
  expect(result.branch.moves).toEqual([]);
  expect(result.duplicates).toHaveLength(1);
  expect(result.duplicates[0]).toHaveLength(2);
  expect(result.canonical.trim()).toBe(result.saved.pgn.trim());
  expect(result.removed).toBe(2);
  expect(result.reindex.indexed).toBe(1);
  expect(result.reopened.count).toBe(1);
  expect(result.record.revision).toBe(2);
  expect(result.stats.count).toBe(1);
});

for (const importWorkers of [1, 4])
  test(`native imports cancel with ${importWorkers} workers and remain usable`, async ({
    page,
  }) => {
    await holdCommittedImportUntilCancelled(page);
    await page.goto("./");
    const result = await page.evaluate(async (importWorkers) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      try {
        const lib = await client.request("create", {
          name: "Cancel native batches",
        });
        const comment = "annotation ".repeat(6000);
        const games = Array.from(
          { length: 150 },
          (_, i) => `[Event "Game ${i}"]\n1.e4 {${comment}} e5 *\n\n`,
        );
        const file = new File(games, "cancel.pgn");
        const pending = client.request(
          "import",
          { db: lib.id, files: [file], importWorkers },
          () => pending.cancel(),
        );
        const result = await pending;
        const rows = await client.request("query", {
          db: lib.id,
          offset: 0,
          limit: 1,
        });
        const reopened = new DatabaseClient();
        const again = await reopened.request("query", {
          db: lib.id,
          offset: 0,
          limit: 1,
        });
        reopened.close();
        return { result, count: rows.count, again: again.count };
      } finally {
        client.close();
      }
    }, importWorkers);
    expect(result.result.cancelled).toBe(true);
    expect(result.count).toBeGreaterThan(0);
    expect(result.count).toBeLessThan(150);
    expect(result.result.imported).toBe(result.count);
    expect(result.again).toBe(result.count);
  });

test("parallel imports preserve sequential bytes, ordering, duplicates and variation indexes", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const { START } = await import(base + "model.ts");
    const { readBinary } = await import(base + "storage-binary.ts");
    const client = new DatabaseClient();
    const comment = 'José [Event "not a boundary"] '.repeat(10);
    const games = Array.from(
      { length: 28000 },
      (_, i) =>
        `[Event "Ordered ${i}"]\n[White "Player ${i % 5}"]\n1.e4 {${comment}} e5 2.Nf3 (2.Bc4 -- 3.Qh5) Nc6 *\n\n`,
    );
    games.splice(17000, 0, '[Event "Invalid"]\n1.e5 *\n\n');
    games.push(games[0]); // Duplicate in another batch must change precomputed tree counts.
    const source = new File(games, "parallel.pgn");
    const request = <T>(r: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    const digest = async (blob: Blob) =>
      Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
        ),
      ).join(",");
    const snapshot = async (id: string) => {
      const db = await request(indexedDB.open("chesswizard-freebase"));
      try {
        const segments: any[] = readBinary(await request(
          db
            .transaction("nativeSegments")
            .objectStore("nativeSegments")
            .index("db")
            .getAll(id),
        ));
        segments.sort((a, b) => a.start - b.start);
        const rows = [];
        for (const s of segments) {
          const b: any = readBinary(await request(
            db
              .transaction("nativeBlocks")
              .objectStore("nativeBlocks")
              .get(s.id),
          ));
          rows.push({
            count: s.count,
            active: Array.from(s.active),
            orders: Array.from(s.orders),
            source: await digest(b.pgn),
            index: await digest(b.index),
            filter: await digest(s.filter),
            catalog: await new Response(
              b.catalog.stream().pipeThrough(new DecompressionStream("gzip")),
            ).text(),
            trees: s.trees,
          });
        }
        return rows;
      } finally {
        db.close();
      }
    };
    try {
      const sequential = await client.request("create", { name: "Sequential" });
      const parallel = await client.request("create", { name: "Parallel" });
      const args = { files: [source], skipDuplicates: true, bulk: true };
      const a = await client.request("import", {
        ...args,
        db: sequential.id,
        importWorkers: 1,
      });
      const b = await client.request("import", {
        ...args,
        db: parallel.id,
        importWorkers: 4,
      });
      const snapshotsEqual =
        JSON.stringify(await snapshot(sequential.id)) ===
        JSON.stringify(await snapshot(parallel.id));
      const tree = await client.request("tree", {
        db: parallel.id,
        fen: START,
      });
      const rows = await client.request("query", {
        db: parallel.id,
        offset: 27999,
        limit: 1,
      });
      return {
        a,
        b,
        snapshotsEqual,
        count: tree.total,
        last: rows.rows[0].headers.Event,
      };
    } finally {
      client.close();
    }
  });
  expect(result.snapshotsEqual).toBe(true);
  for (const r of [result.a, result.b]) {
    expect(r.imported).toBe(28000);
    expect(r.skipped).toBe(1);
    expect(r.rejectedCount).toBe(1);
  }
  expect(result.count).toBe(28000);
  expect(result.last).toBe("Ordered 27999");
});

for (const importWorkers of [1, 4])
  test(`large annotated imports recover after a malformed game with ${importWorkers} workers`, async ({
    page,
  }) => {
    await page.goto("./");
    const result = await page.evaluate(async (importWorkers) => {
      const base = "/freebase/src/";
      const { DatabaseClient } = await import(base + "database.ts");
      const client = new DatabaseClient();
      const header = (name: string) =>
        `[Event "${name}"]\n[White "A"]\n[Black "B"]\n[Result "*"]\n\n`;
      const games = Array.from(
        { length: 40 },
        (_, i) =>
          header(`Annotated ${i}`) +
          `1.e4 {${"annotation ".repeat(30000)}} e5 2.Nf3 *\n\n`,
      );
      games.splice(
        1,
        0,
        header("Broken") + "1.d4 {text {extra opening brace} *\n\n",
      );
      try {
        const lib = await client.request("create", {
          name: "Recover annotations",
        });
        const file = new File(games, "annotations.pgn");
        const imported = await client.request("import", {
          db: lib.id,
          files: [file],
          bulk: true,
          importWorkers,
        });
        const last = await client.request("query", {
          db: lib.id,
          offset: 39,
          limit: 1,
        });
        const tree = await client.request("tree", {
          db: lib.id,
          fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        });
        return {
          imported,
          count: last.count,
          last: last.rows[0].headers.Event,
          total: tree.total,
          bytes: file.size,
        };
      } finally {
        client.close();
      }
    }, importWorkers);
    expect(result.bytes).toBeGreaterThan(8 * 1024 * 1024);
    expect(result.imported.imported).toBe(40);
    expect(result.imported.rejectedCount).toBe(1);
    expect(result.count).toBe(40);
    expect(result.total).toBe(40);
    expect(result.last).toBe("Annotated 39");
  });

test("a later prefetch error keeps earlier games committed and searchable", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const client = new DatabaseClient();
    try {
      const lib = await client.request("create", {
        name: "Preserve earlier batches",
      });
      const file = new File(
        [
          '[Event "Before oversized record"]\n1.e4 e5 *\n\n',
          '[Event "Oversized"]\n1.d4 {',
          "x".repeat(9 * 1024 * 1024),
        ],
        "oversized.pgn",
      );
      let error = "";
      try {
        await client.request("import", {
          db: lib.id,
          files: [file],
          bulk: true,
          importWorkers: 4,
        });
      } catch (e) {
        error = String(e);
      }
      const found = await client.request("query", {
        db: lib.id,
        offset: 0,
        limit: 1,
      });
      return { error, count: found.count, event: found.rows[0]?.headers.Event };
    } finally {
      client.close();
    }
  });
  expect(result.error).toContain("per game, not per database");
  expect(result.count).toBe(1);
  expect(result.event).toBe("Before oversized record");
});

test("legacy origin-qualified notation survives duplicate checks and replay", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const { parseGame } = await import(base + "model.ts");
    const client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "Legacy notation" });
      const header =
        '[Event "Legacy"]\n[FEN "7k/8/1p6/8/8/8/8/7K b - - 0 17"]\n\n';
      const imported = await client.request("import", {
        db: lib.id,
        text: header + "17...bxb5 *\n\n" + header + "17...b5 *",
        bulk: true,
        skipDuplicates: true,
      });
      const rows = await client.request("query", {
        db: lib.id,
        offset: 0,
        limit: 1,
      });
      const saved = await client.request("get", { id: rows.rows[0].id });
      return { imported, uci: parseGame(saved.pgn).nodes[1].uci };
    } finally {
      client.close();
    }
  });
  expect(result.imported.imported).toBe(1);
  expect(result.imported.skipped).toBe(1);
  expect(result.imported.rejectedCount).toBe(0);
  expect(result.uci).toBe("b6b5");
});

test("a failed parallel worker reports an error and permits a later import", async ({
  page,
}) => {
  // Inject a child-worker construction failure inside the database worker.
  // Firefox does not intercept nested worker requests through page.route.
  await page.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (String(url).includes("database.worker")) {
          const module = new URL(String(url), location.href).href;
          const script = `
            const Original = self.Worker;
            self.Worker = class extends Original {
              constructor(url, options) {
                if (String(url).includes('bulk-import.worker')) throw new Error('Import worker could not start');
                super(url, options);
              }
            };
            const queued = []; self.onmessage = (event) => queued.push(event);
            import(${JSON.stringify(module)}).then(() => { for (const event of queued) self.onmessage(event); });
          `;
          url = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
        }
        super(url, options);
      }
    };
  });
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { DatabaseClient } = await import(base + "database.ts");
    const client = new DatabaseClient();
    try {
      const lib = await client.request("create", { name: "Worker failure" });
      let error = "";
      try {
        await client.request("import", {
          db: lib.id,
          text: '[Event "Test"]\n1.e4 *',
          bulk: true,
          importWorkers: 2,
        });
      } catch (e) {
        error = String(e);
      }
      const retry = await client.request("import", {
        db: lib.id,
        text: '[Event "Test"]\n1.e4 *',
        bulk: true,
        importWorkers: 1,
      });
      const rows = await client.request("query", { db: lib.id });
      return { error, retry: retry.imported, count: rows.count };
    } finally {
      client.close();
    }
  });
  expect(result.error).toMatch(/worker/i);
  expect(result.retry).toBe(1);
  expect(result.count).toBe(1);
});

test("games become replayable before a large import completes", async ({
  page,
}) => {
  // Hold the real import after its first committed batch until Stop. Fast
  // machines can otherwise finish all 45k games before the first list paints.
  await holdCommittedImportUntilCancelled(page);
  await page.goto("./");
  await expect(
    page.getByRole("button", { name: "＋ Open database" }),
  ).toBeEnabled();
  await page.evaluate(() => {
    const line =
      "1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6 8.c3 O-O 9.h3 Nb8 10.d4 Nbd7 11.c4 c6 12.cxb5 axb5 13.Nc3 Bb7 14.Bg5 b4 15.Nb1 h6 16.Bh4 c5 17.dxe5 Nxe4 18.Bxe7 Qxe7 19.exd6 Qf6 20.Nbd2 *";
    const text = Array.from(
      { length: 45000 },
      (_, i) =>
        `[Event "Live ${i}"]\n[White "Alpha"]\n[Black "Beta"]\n${line}\n\n`,
    ).join("");
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], "live-reference.pgn"));
    const input = document.querySelector(
      "input[type=file]",
    ) as HTMLInputElement;
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const first = page.locator(".fb-game-table tbody tr").first();
  await expect(
    first.getByRole("button", { name: "Alpha", exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(
    page.getByRole("button", { name: "Stop", exact: true }),
  ).toBeVisible();
  await first.getByRole("button", { name: "Alpha", exact: true }).click();
  await page.getByRole("button", { name: "Next move", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("e4");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  // Cancellation waits for the committed batch and the reader's list refresh.
  // Firefox on a cold CI runner can take longer than a normal UI assertion.
  await expect(page.getByRole("status")).toContainText("stopped", { timeout: 15000 });
  await expect(page.locator(".fb-navigation")).toContainText("e4");
});
