// Opt-in timing of the real importer, using a separate browser profile.
// Usage: FREEBASE_CHROMIUM=/path/to/chromium node scripts/profile-reference-import.mjs file.pgn 10000
import { chromium } from "@playwright/test";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";

if (!process.argv[2]) throw new Error("Supply a PGN file");
const count = Number(process.argv[3] || 10000);
if (!Number.isInteger(count) || count < 1)
  throw new Error("Invalid sample size");
const base =
  process.env.FREEBASE_BENCH_URL || "http://127.0.0.1:5290/freebase/";
// Use on-disk IndexedDB like a normal browser, not an incognito memory store.
const profile = await mkdtemp(
  path.join(os.tmpdir(), "freebase-import-profile-"),
);
const context = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.FREEBASE_CHROMIUM,
  headless: true,
});
try {
  const page = context.pages()[0] || (await context.newPage());
  await page.exposeFunction("profileProgress", (p) =>
    console.error(JSON.stringify(p)),
  );
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(base);
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.id = "profile-file";
    input.hidden = true;
    document.body.append(input);
  });
  await page
    .locator("#profile-file")
    .setInputFiles(path.resolve(process.argv[2]));
  const result = await page.evaluate(
    async ({ base, count }) => {
      const { PgnByteStream } = await import(base + "src/pgn-stream.ts");
      const { DatabaseClient } = await import(base + "src/database.ts");
      const file = document.querySelector("#profile-file").files[0];
      const reader = file.stream().getReader();
      const splitter = new PgnByteStream();
      const games = [];
      try {
        while (games.length < count) {
          const { value, done } = await reader.read();
          games.push(
            ...splitter.push(value, done).slice(0, count - games.length),
          );
          if (done) break;
        }
      } finally {
        await reader.cancel();
        reader.releaseLock();
      }
      const client = new DatabaseClient();
      try {
        const library = await client.request("create", {
          name: "Import timing sample",
        });
        const result = await client.request(
          "import",
          {
            db: library.id,
            text: games.join("\n\n"),
            skipDuplicates: true,
            profile: true,
          },
          (p) => {
            if (
              p.message.startsWith("Imported") &&
              /(?:0,000|5,000) games$/.test(p.message)
            )
              void window.profileProgress(p);
          },
        );
        return {
          file: file.name,
          storage: "persistent IndexedDB",
          sampled: games.length,
          imported: result.imported,
          skipped: result.skipped,
          rejectedCount: result.rejectedCount,
          timings: result.timings,
        };
      } finally {
        client.close();
      }
    },
    { base, count },
  );
  console.log(JSON.stringify(result, null, 2));
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
