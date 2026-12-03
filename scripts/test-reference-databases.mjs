// Opt-in, real-file browser test. All writes stay in its own browser profile.
// Usage: FREEBASE_CHROMIUM=/path/to/chromium node scripts/test-reference-databases.mjs file.cbh file.cbv file.pgn
// CBH companion files are selected automatically from the same directory.
import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

const files = process.argv.slice(2).map((f) => path.resolve(f));
if (!files.length) throw new Error("Supply CBH/CBV/PGN files to test");
const base =
  process.env.FREEBASE_BENCH_URL || "http://127.0.0.1:5290/freebase/";
const output = path.resolve(
  process.env.FREEBASE_REFERENCE_OUTPUT ||
    `test-results/reference-${Date.now()}`,
);
await mkdir(output, { recursive: true });
const report = process.env.FREEBASE_REFERENCE_RESUME
  ? JSON.parse(await readFile(path.join(output, "report.json"), "utf8"))
  : {
      started: new Date().toISOString(),
      output,
      databases: [],
      errors: [],
      externalRequests: [],
    };
let writing = Promise.resolve();
const save = () =>
  (writing = writing.then(() =>
    writeFile(
      path.join(output, "report.json"),
      JSON.stringify(report, null, 2),
    ),
  ));
const log = (data) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), ...data }));
const context = await chromium.launchPersistentContext(
  path.join(output, "profile"),
  {
    executablePath: process.env.FREEBASE_CHROMIUM,
    headless: true,
    locale: "en-US",
    viewport: { width: 1440, height: 1060 },
  },
);
const page = context.pages()[0] || (await context.newPage());
// Edits during a long reference run must not reload and destroy its workers.
await page.routeWebSocket(/.*/, () => {});
page.on("pageerror", (e) => {
  report.errors.push(String(e));
  log({ pageError: String(e) });
});
page.on("crash", () => {
  report.errors.push("Renderer crashed");
  log({ pageError: "Renderer crashed" });
});
page.on("request", (r) => {
  if (
    /^https?:/.test(r.url()) &&
    new URL(r.url()).origin !== new URL(base).origin
  )
    report.externalRequests.push(r.url());
});
let active;
await page.exposeFunction("referenceProgress", (p) => {
  log(p);
  if (active) {
    active.progress = p;
    if (p.phase === "check-complete") active.checks.push(p);
    void save();
  }
});
try {
  for (const file of files) {
    const companions = /\.cbh$/i.test(file)
      ? (await readdir(path.dirname(file)))
          .filter(
            (name) =>
              /\.(cbg|cbp|cbt|cba)$/i.test(name) &&
              name.slice(0, -4).toLowerCase() ===
                path.basename(file).slice(0, -4).toLowerCase(),
          )
          .map((name) => path.join(path.dirname(file), name))
      : [];
    const item = report.databases.find((d) => d.file === file) || {
      file,
      bytes: (await stat(file)).size,
      started: new Date().toISOString(),
      checks: [],
    };
    if (!report.databases.includes(item)) report.databases.push(item);
    item.sourceFiles = [file, ...companions];
    item.totalSourceBytes = (
      await Promise.all(item.sourceFiles.map((source) => stat(source)))
    ).reduce((sum, info) => sum + info.size, 0);
    active = item;
    delete item.error;
    delete item.passed;
    delete item.finished;
    item.checks = [];
    await save();
    await page.goto(base);
    // A separate file input supplies a real disk-backed File, without triggering
    // a second UI import or copying a giant file through Playwright's protocol.
    await page.evaluate(() => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.id = "reference-file";
      input.hidden = true;
      document.body.append(input);
    });
    await page.locator("#reference-file").setInputFiles(item.sourceFiles);
    log({ file, phase: "import-start" });
    try {
      const imported =
        item.import ||
        (await page.evaluate(
          async ({ base }) => {
            const { DatabaseClient } = await import(base + "src/database.ts");
            const { convertChessBase } = await import(
              base + "src/converters.ts"
            );
            const client = new DatabaseClient();
            window.referenceClient = client;
            const selected = Array.from(
              document.querySelector("#reference-file").files,
            );
            const file = selected[0];
            const library = await client.request("create", { name: file.name });
            window.referenceLibrary = library.id;
            let last = 0,
              ticks = 0,
              latest = { message: "Starting" };
            const tick = setInterval(() => ticks++, 100);
            const heartbeat = setInterval(
              () =>
                window.referenceProgress({
                  phase: "heartbeat",
                  ...latest,
                  ticks,
                }),
              30000,
            );
            const progress = (p) => {
              latest = p;
              if (performance.now() - last > 30000) {
                last = performance.now();
                window.referenceProgress({ phase: "progress", ...p, ticks });
              }
            };
            const start = performance.now();
            let conversionMs = 0,
              warning = "",
              source = { files: [file] };
            try {
              if (/\.(cbh|cbv)$/i.test(file.name)) {
                const converted = await convertChessBase(selected, progress);
                conversionMs = Math.round(performance.now() - start);
                warning = converted.warning;
                source = { files: [converted.file] };
                window.referenceProgress({
                  phase: "conversion-complete",
                  conversionMs,
                  warning,
                  bytes: converted.file.size,
                });
              }
              const result = await client.request(
                "import",
                { db: library.id, ...source, skipDuplicates: true },
                progress,
              );
              return {
                ...result,
                library: library.id,
                conversionMs,
                warning,
                totalMs: Math.round(performance.now() - start),
                ticks,
                storage: await navigator.storage.estimate(),
              };
            } finally {
              clearInterval(tick);
              clearInterval(heartbeat);
            }
          },
          { base },
        ));
      item.import = imported;
      log({
        file,
        phase: "import-complete",
        ...imported,
        rejected: imported.rejected?.map(({ game, error }) => ({
          game,
          error,
        })),
      });
      await save();
      if (!imported.imported) throw new Error("No games imported");
      const checks = await page.evaluate(
        async ({ base, library, count }) => {
          window.referenceClient?.close();
          const { DatabaseClient } = await import(base + "src/database.ts");
          const client = new DatabaseClient();
          window.referenceClient = client;
          const { parseGame, mainline, positionKey, START } = await import(
            base + "src/model.ts"
          );
          const checks = [];
          const timed = async (
            name,
            op,
            args,
            validate,
            details = (r) => ({ count: r.count ?? r.total }),
          ) => {
            window.referenceProgress({ phase: "check-start", name });
            const start = performance.now();
            const result = await client.request(op, { db: library, ...args });
            validate(result);
            const check = {
              name,
              ms: Math.round(performance.now() - start),
              ...details(result),
            };
            checks.push(check);
            window.referenceProgress({ phase: "check-complete", ...check });
            return result;
          };
          const assert = (ok, message) => {
            if (!ok) throw new Error(message);
          };
          for (const offset of [0, Math.floor(count / 2), count - 1]) {
            const found = await timed(
              `page-${offset}`,
              "query",
              { search: {}, offset, limit: 1 },
              (r) => {
                assert(
                  r.count === count && r.rows.length === 1,
                  "Pagination/count mismatch",
                );
              },
            );
            const game = await client.request("get", { id: found.rows[0].id });
            const tree = parseGame(game.pgn);
            const line = mainline(tree);
            for (const ply of [
              ...new Set([Math.min(16, line.length), line.length]),
            ]) {
              const fen = ply ? line[ply - 1].fen : START;
              const ids = await timed(
                `position-${offset}-ply-${ply}`,
                "ids",
                { search: { position: fen } },
                (r) =>
                  assert(
                    r.includes(game.id),
                    "Position search omitted its source game",
                  ),
                (r) => ({ count: r.length }),
              );
              const listing = await timed(
                `position-page-${offset}-ply-${ply}`,
                "query",
                { search: { position: fen }, offset: 0, limit: 20 },
                (r) => assert(r.count === ids.length, "Position count changed"),
              );
              for (const row of listing.rows.slice(0, 3)) {
                const other = await client.request("get", { id: row.id });
                assert(
                  parseGame(other.pgn).nodes.some(
                    (n) => positionKey(n.fen) === positionKey(fen),
                  ),
                  "Position search returned a false match",
                );
              }
            }
            await timed(
              `player-${offset}`,
              "query",
              { search: { white: game.headers.White }, offset: 0, limit: 20 },
              (r) => {
                assert(
                  r.count > 0 &&
                    r.rows.every((row) =>
                      row.headers.White.toLowerCase().includes(
                        game.headers.White.toLowerCase(),
                      ),
                    ),
                  "Player index mismatch",
                );
              },
            );
          }
          const opening = await timed(
            "opening-tree",
            "tree",
            { fen: START },
            (r) => {
              assert(
                r.total > 0 &&
                  r.total <= count &&
                  r.moves.length > 0 &&
                  r.index === "chess_db WASM",
                "Opening tree missing",
              );
              assert(
                r.moves.every((m) => m.white + m.black + m.draws <= m.games),
                "Invalid outcome totals",
              );
            },
            (r) => ({ count: r.total, index: r.index, moves: r.moves }),
          );
          const replyFen = parseGame(`1. ${opening.moves[0].san} *`).nodes[1]
            .fen;
          await timed("opening-reply-tree", "tree", { fen: replyFen }, (r) =>
            assert(r.total > 0 && r.moves.length > 0, "Reply tree missing"),
          );
          for (const white of ["Carlsen", "Botvinnik"])
            await timed(
              `reference-player-${white}`,
              "query",
              { search: { white }, offset: 0, limit: 10 },
              (r) => assert(r.count > 0, "Reference player missing"),
            );
          client.close();
          return checks;
        },
        { base, library: imported.library, count: imported.imported },
      );
      item.checks = checks;
      await save();
      await page.reload();
      item.reopened = await page.evaluate(
        async ({ base, library, count }) => {
          const { DatabaseClient } = await import(base + "src/database.ts");
          const client = new DatabaseClient();
          try {
            const started = performance.now();
            const libraries = await client.request("libraries");
            if (libraries.find((l) => l.id === library)?.count !== count)
              throw new Error("Saved database count changed after reload");
            const found = await client.request("query", {
              db: library,
              search: {},
              offset: count - 1,
              limit: 1,
            });
            if (found.count !== count || !found.rows.length)
              throw new Error("Saved game missing after reload");
            return {
              count: found.count,
              lastGame: found.rows[0].id,
              ms: Math.round(performance.now() - started),
            };
          } finally {
            client.close();
          }
        },
        { base, library: imported.library, count: imported.imported },
      );
      await page
        .locator(".fb-db")
        .filter({ hasText: path.basename(file) })
        .click();
      await expect(page.locator(".fb-games-head")).toContainText(
        `${imported.imported.toLocaleString("en-US")} of ${imported.imported.toLocaleString("en-US")}`,
        { timeout: 120000 },
      );
      const firstRow = page.locator(".fb-game-table tbody tr").first();
      await firstRow.locator("td").nth(6).click();
      await expect(firstRow).toHaveClass("current");
      await expect(page.locator(".fb-notation .fb-move").first()).toBeInViewport();
      await page
        .getByRole("button", { name: "Next move", exact: true })
        .click();
      await expect(page.locator('.fb-notation [aria-current="step"]')).toBeInViewport();
      await page
        .getByRole("button", { name: "Previous move", exact: true })
        .click();
      await expect(page.locator(".fb-navigation")).toContainText("Starting position");
      item.uiReplay = true;
      await page.screenshot({
        path: path.join(output, path.basename(file) + ".png"),
      });
      const expected = Number(process.env.FREEBASE_EXPECT_GAMES || 0);
      item.accountedGames =
        imported.imported + imported.skipped + imported.rejectedCount;
      if (expected && item.accountedGames !== expected)
        throw new Error(
          `Accounted for ${item.accountedGames}/${expected} source games`,
        );
      item.passed = true;
    } catch (error) {
      item.error = String(error);
      log({ file, phase: "failed", error: String(error) });
    }
    item.finished = new Date().toISOString();
    await save();
  }
} finally {
  report.finished = new Date().toISOString();
  await save();
  await context.close();
  log({ report: path.join(output, "report.json") });
}
if (
  report.databases.some((d) => !d.passed) ||
  report.errors.length ||
  report.externalRequests.length
)
  process.exitCode = 1;
