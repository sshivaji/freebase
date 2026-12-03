// Opt-in, read-only book build from a local PGN in an isolated browser.
// Start a separate dev server; never attach a personal browser profile.
import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { stat } from 'node:fs/promises';
const filename = process.argv[2];
if (!filename) throw new Error('Usage: FREEBASE_BENCH_URL=http://127.0.0.1:5187/freebase/ node scripts/benchmark-book.mjs /path/to/games.pgn');
const base = process.env.FREEBASE_BENCH_URL;
if (!base) throw new Error('Set FREEBASE_BENCH_URL to a separate test dev server.');
const before = await stat(filename);
const browser = await chromium.launch({ executablePath: process.env.FREEBASE_CHROMIUM });
try {
  const page = await browser.newPage();
  await page.goto(base);
  await page.evaluate(() => { const input = document.createElement('input'); input.type = 'file'; input.id = 'bench-source'; input.hidden = true; document.body.appendChild(input); });
  await page.locator('#bench-source').setInputFiles(resolve(filename));
  let last = 0;
  await page.exposeFunction('bookProgress', (progress) => { if (Date.now() - last > 15000) { last = Date.now(); console.error(progress.message); } });
  const result = await page.evaluate(async ({ base, moves }) => {
    const { buildBook } = await import(base + 'src/book-builder.ts');
    const { lookupBook } = await import(base + 'src/polyglot.ts');
    const { START } = await import(base + 'src/model.ts');
    const source = document.querySelector('#bench-source').files[0];
    let ticks = 0; const timer = setInterval(() => ticks++, 20);
    try {
      const started = performance.now();
      const built = await buildBook(source, { moves, minGames: 3, variations: false }, (p) => window.bookProgress(p));
      const wallMs = performance.now() - started;
      const root = await lookupBook(new File([built.blob], 'reference.bin'), START);
      if (!root.length || root.some((m) => m.weight <= 0)) throw new Error('Book root verification failed');
      return { sourceBytes: source.size, movesPerGame: moves, minimumGames: 3, games: built.games, rejected: built.rejected,
        positions: built.positions, moves: built.moves, bookBytes: built.blob.size, wallMs: Math.round(wallMs), mainThreadTicks: ticks, root, errorSamples: built.errors };
    } finally { clearInterval(timer); }
  }, { base, moves: Number(process.env.FREEBASE_BOOK_MOVES || 20) });
  const after = await stat(filename);
  if (after.mtimeMs !== before.mtimeMs || after.size !== before.size) throw new Error('Source file changed during the benchmark');
  console.log(JSON.stringify(result, null, 2));
} finally { await browser.close(); }
