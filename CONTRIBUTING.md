# Contributing to Freebase

Freebase is a standalone TypeScript/React application. All chess computation and database storage run in the browser. Keep it usable as static files under a configurable URL prefix; do not introduce a required server, account, desktop executable or parent-project import.

## Local development

Use Node 20.19+ or 22.12+ and run `npm ci`, then `npm run dev`. Installation obtains the pinned engine binaries, networks and corresponding source archives described in `THIRD_PARTY.md`. Normal users download runtime assets only when used, not these source archives.

Work on generated sample PGNs or a separate copy of a reference database. Never run automation against a personal browser profile. By default Playwright uses its own ephemeral profile and port **5187**, separate from the interactive application on **5290**. Do not reuse the application server unless you deliberately set `FREEBASE_REUSE_TEST_SERVER=1`.

## Checks

```sh
npm test
npm run build
npx playwright install chromium firefox webkit
npm run test:browser
FREEBASE_BROWSER=firefox npm run test:browser
FREEBASE_BROWSER=webkit npm run test:browser
```

Choose a separate unprivileged port using `FREEBASE_TEST_PORT` when running suites concurrently. Browser output directories are separated by browser. `FREEBASE_CHROMIUM` can name an existing Chromium executable; it is ignored for Firefox/WebKit.

The included `.github/workflows/check.yml` runs for pushes and pull requests in this repository. It installs pinned dependencies, runs unit/native checks and production builds, and checks Chromium, Firefox and WebKit on separate runners. It also exercises public UI workflows against the built static files and preserves failure reports. It does not publish or deploy anything.

Some tests import source modules to check storage/index invariants and require the development server. Tests that exercise only the public interface can also run against production files after `npm run build`:

```sh
FREEBASE_TEST_PREVIEW=1 npm run test:browser -- tests/workspace.spec.ts tests/print.spec.ts tests/board-style.spec.ts --grep 'local import, variation|real browser Stockfish|ChessBase CBH|mark a diagram|board styles|3D preference'
```

The browser engine tests run the real WASM engines. An engine's timeout, missing-asset behavior, promotion/castling/en-passant handling, score perspective, cancellation and repeated searches matter as much as finding a legal first move. All displayed evaluations use White's perspective.

The optional native agreement checks require a C++ compiler:

```sh
npm run test:chessdb-native
# Also compile Scoutfish and compare its compact index and query results:
npm run test:scoutfish-native
```

Rebuilding committed WASM requires Emscripten 4.0.23 (`EMXX=/path/to/em++` is supported). Use `npm run build:scoutfish` for the pattern evaluator and `npm run build:chessdb` for its shared PGN/index decoder. See the README for converter and opening-data rebuild commands. When changing native parsing, compare native/WASM behavior and verify record accounting; do not silently drop malformed games to improve a benchmark. Scoutfish mainline queries and variation-aware exact position queries have intentionally different scopes; cover both, including FEN starts, edits, older indexes and cancellation.

## Data and interfaces

Preserve comments, variations, headers and exact source records on import/export. Mutations must check revisions and publish game/index updates atomically. Keep large work in bounded workers with cancellation and progress. Test both row and native database backends. Never replace indexed lookup with a full game replay scan without measuring and documenting the change.

Browser storage is not a backup. Offer portable PGN/book exports, explain partial imports, and retain existing data if a rebuild fails. Avoid migrations that rewrite all personal databases unnecessarily. The binary-storage adapter probes Blob support and uses bounded ArrayBuffer records when the browser rejects stored Blobs; readers accept both representations.

Keep the default interface compact. Put less frequent controls in a clearly labelled menu, retain keyboard replay, and make editing inputs immune to board shortcuts. User content is plain text; never interpolate PGN comments or headers as trusted HTML.

## Evidence and licensing

Update `docs/FEATURE_PARITY.md` when a capability is added or found incomplete. Distinguish actual application observations, manual descriptions, implementation, and automated coverage. A passed fixture is not proof of complete compatibility with a proprietary format.

Include only redistributable dependencies and example data, with provenance and required notices. Keep private databases, screenshots of personal tabs, credentials and machine-specific logs out of the source tree. Changes to bundled binaries must include the corresponding source/build information. Do not add unlicensed commercial books, engines or databases.
