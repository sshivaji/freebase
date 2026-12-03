# Freechess comparison with ChessBase 13

Audit date: October 13, 2026. Desktop reference: the installed Windows **ChessBase 13.15.0.0**. Freechess baseline: commit `9292654bd01b2efdf2d811b50a6a294b655c4af4`, plus the audit fixtures and test corrections described below.

Freechess covers the core browser database, PGN editing, search and engine-analysis workflows. **Full ChessBase 13 or HIARCS parity is incomplete.** The baseline's most serious finding was silent loss of first-move variations during CBH and CBV conversion. The October 13 renderer repair preserves those branches in the same fixtures; Annotator and other extra native metadata remain unsupported and are now explained in import notices/reports. The baseline observations and validation below remain historical audit evidence.

## Comparison method

The running Windows application was accessed from WSL through PowerShell, Windows UI Automation, mouse/keyboard interaction and screenshots. Its installed English manual, `Manual/eng.pdf`, supplied the broader feature inventory. This comparison uses version 13; earlier comparisons against version 18 documentation remain separate.

The original [seven-game PGN fixture](../tests/fixtures/chessbase13-audit.pgn) contains nested variations, comments, a NAG, an extra PGN header, two transposing move orders, both castling sides, en passant, a knight underpromotion, a Black-to-move promotion study and a position appearing only in a variation. It contains no commercial games or personal data.

ChessBase opened all seven games. They were copied into a new empty CBH database and archived as an unencrypted CBV. Reopening the native database in ChessBase confirmed that its annotations and first-move variation were saved. The generated [native fixtures and provenance](../tests/fixtures/chessbase13/PROVENANCE.txt) are included for repeatable tests without requiring ChessBase in CI.

Freechess was tested in isolated Chrome for Testing 153.0.8010.12 profiles under WSL, using Node 22.14.0 and npm 10.9.2. The shared-fixture checks compare replayed mainlines and final FENs against independent chess.js replay. Both row and native storage backends were exercised. Windows also fetched the WSL dev server successfully over `http://127.0.0.1:5186/freebase/` with HTTP 200. Windows Edge, Firefox and WebKit were not rerun in this audit.

## Directly checked workflows

| Workflow | Installed ChessBase 13 observation | Freechess result |
| --- | --- | --- |
| PGN database opening | Seven records opened with the expected names, dates, events and ratings. | All seven imported; reload retained them. |
| Comments and nested variations | Main note, nested note and the alternative 2.Bc4 line displayed and survived clipboard PGN export. | Preserved through replay, reload and PGN copying. |
| Annotation symbols | The imported Nf3 $1 appeared as Nf3!. | The NAG survived PGN copying. |
| Unknown PGN headers | Clipboard export omitted the custom AuditTag. | PGN import and copying retained it. |
| Castling and FEN copying | Selecting the final ...O-O produced the independently expected board and FEN. | UI replay and Copy FEN matched independent replay. |
| Promotions, FEN studies and en passant | Native save and conversion retained all seven mainlines, including these records. | Every UI endpoint and exported mainline matched independent replay. |
| Player search in either color | Audit, Alpha returned the two White games and one Black game. | Exact player search returned the same three records in both storage backends. |
| CBH database creation | The seven PGN records were saved into a new native database. | Seven records converted without reported unsupported records; fidelity is partial below. |
| CBV archiving | Unencrypted archive creation completed. | Archive unpacking and conversion retained the same seven mainlines and midgame annotations. |
| Variation at move 1 | Native game 7 still displayed and exported the full 1.d4 branch. | Baseline CBH/CBV omitted it; the repaired converter retains the complete branch and comment, including searchable positions and replay after reload. |
| Annotator metadata | Native game 1 exported Annotator = Freechess audit. | PGN import retained it; native conversion still omits it, with an explicit import notice and downloadable report. |
| Live engine analysis | Fritz 11 SE started and displayed two calculated continuations. | Existing real-engine browser checks passed for the bundled WASM engines. Different engines were used; scores and search speed were not compared. |

## Baseline conversion findings

### First move variation loss — repaired October 13

Native fixture game 7 contains:

```pgn
1. e4 (1. d4 d5 2. c4 e6 3. Nc3 Nf6 {Variation position}) c5 2. Nf3 d6 *
```

Both native import routes originally produced only:

```pgn
1. e4 c5 2. Nf3 d6 *
```

ChessBase's reopened native game has 11 tree nodes including the root; the baseline converted game had five. All six variation moves and their comment disappeared. The converter nevertheless reported **7 games written, 0 errors, 0 unsupported records skipped**. Position searches on the lost variation consequently could not recover that game.

The baseline C++ renderer started at the root's first child without passing its sibling moves into the alternative-rendering state. The repaired [renderer](../vendor/cbh2pgn/cbh2pgn.cpp) carries root alternatives into the first move, emitting them immediately after that move and before its mainline continuation. The committed JS/WASM assets are rebuilt with Emscripten 4.0.23. Full move-tree comparisons verify every branch, position, comment and NAG across all seven fixtures, rather than relying on record counts.

The [audit browser tests](../tests/chessbase13-audit.spec.ts) no longer contain expected-failure markers. Eleven ordinary passing cases cover PGN replay, both native formats, both storage backends, searchable variation positions, explicit metadata-omission reports and UI replay/reload. This establishes fidelity for these fixtures, not every proprietary record type or ChessBase release.

### Annotator metadata is omitted

ChessBase's clipboard PGN from the saved native game includes `[Annotator "Freechess audit"]`. The converter's output lacks that header. The importer accepts CBG, CBP, CBT and optional CBA companions; it does not read the additional sidecars containing broader native metadata. This is a metadata-fidelity limitation distinct from the branch-rendering bug.

Import notices and downloadable reports now explain these missing metadata fields even when all games convert with zero errors. Use PGN interchange when preserving this metadata is required. Keep original ChessBase files as the reference.

## Broader feature gaps

The table distinguishes features exercised above from the installed version 13 manual and source/regression inspection. A manual entry establishes the intended ChessBase workflow, not that every variation of it was executed during this audit.

| Capability | Freechess coverage | Remaining difference |
| --- | --- | --- |
| Undo, redo, variation promotion, merging and recovery | Browser regressions cover ordinary study editing and draft recovery. | Finite edit history and session-only clean workspace state. |
| Header and exact-position search | Rich header filters, transpositions and variation-aware exact position lookup. | Wildcard player names, explicit result-set inversion/union and more annotation-specific criteria. |
| Visual position setup | Board palette, FEN, castling, en passant and move counters. | No complete desktop setup/notation preference system. |
| Material and maneuver search | Exact structures and Scoutfish piece masks, sequences and geometric attacks. | Version 13's material ranges, positional exclusions/mirroring, duration constraints and sacrifice classification have broader semantics. Scoutfish sequence search uses mainlines. |
| Player preparation | Player index, exact player filtering and basic statistics. | Player dossier, per-color repertoire report, career/opponent history and preparation reports. |
| Opening preparation | Reference tree, ratings/date filters, named openings and local books. | Novelty detection, historical opening reports, critical lines/plans and database-wide classification. |
| Database cleanup | Exact duplicates, bulk header editing and permanent deletion. | Near-duplicate review, richer-record merge, player identity cleanup and mark/delete/restore/compact lifecycle. |
| Engine analysis | MultiPV, options, comparison engines, locked analysis, saved lines and whole-game review. | Arbitrary native executables, local tablebases, engine matches and automatic job resumption after closing the page. |
| Opening books | Polyglot import, creation, editing, merging and export. | ChessBase CTG import/export and its learning/tournament annotations. |
| Training and repertoires | Hidden-line recall and timed engine practice. | Dedicated repertoire identity, persistent progress and spaced repetition. |
| Printing and publication | Annotated HTML, browser print/PDF and SVG/PNG diagrams. | ECO repertoire tables, advanced typesetting and richer publication formats. |
| Workspace and integration | Browser tabs/workspaces and remembered basic preferences. | Saved pane layouts, localization, correspondence/multimedia workflows and electronic boards. |

Relevant installed-manual sections: search mask 2.1.4.1, pages 83–95; player dossier 3.3.5, pages 178–179; openings report 3.6.6, pages 223–225. The existing [feature matrix](FEATURE_PARITY.md) retains the more detailed HIARCS and architectural boundaries.

## Baseline validation and changes

`npm ci` completed, the production build passed, and the unit suite passed **140 tests**, with **three optional native agreement checks skipped**. This WSL installation has no C++ compiler; the opt-in native-build command could not run. The actual WASM parser and search checks in the unit suite ran normally.

The final complete Chromium suite ran **176 cases in 292.5 seconds: 174 passed and two failed as explicitly expected** for the CBH/CBV root-variation bug. There were no unexpected failures or skips. This is regression coverage for the tested cases, not a claim of full desktop feature parity.

Seven selected production browser workflows passed: import/replay/search/export, real Stockfish analysis, CBH/CBV conversion with the existing fixtures, analysis lock, saving an engine line, printing/diagrams and the pattern builder. The new version 13 fixture run had **five ordinary passes and two expected failures** for the confirmed converter bug.

Two existing test synchronization problems were found and corrected:

- The live-import test replaced the first yield in the database module, which had become a Scoutfish search yield. It now pauses the import's committed-batch yield and verifies cancellation while replay remains usable.
- The arrow-persistence test could see the previous Game saved notice and reload before its second save completed. It now waits for the edited game to become clean before reloading. Five isolated repeats of the earlier test passed, while both earlier complete suites exposed the timing problem.

Application behavior and converter binaries were not changed in the baseline audit. Its additions were original fixtures, regression tests, test synchronization corrections and this report. The subsequent repair changes the renderer, rebuilt converter assets and import notices/report availability. No publication or repository visibility change was performed.

Run the repeatable version 13 cases with:

```sh
npm ci
npx playwright install chromium
npm run test:browser -- tests/chessbase13-audit.spec.ts
```

Private screenshots, clipboard PGNs, fixture checksums, fidelity comparisons and JSON/log reports remain in the ignored `test-results/chessbase13/` directory on this machine. The reference-file runner's separate attempt completed import and its early search checks, then hit its corpus-specific requirement for a Carlsen game; that harness failure is not counted as a Freechess compatibility failure.

## Repair validation — October 13, 2026

The converter was rebuilt from the repaired vendored source using Emscripten 4.0.23; matching JS/WASM assets are committed together. **146 unit tests passed**, with three optional native compiler checks skipped, and the production build passed. **All 194 Chromium browser tests passed in 5.2 minutes**, including all **11 audit cases** without expected failures. **Four production workflows passed**: PGN fixture replay/reload, CBH and CBV root-branch replay/reload with metadata reports, and the earlier browser conversion fixture. CI includes these UI cases against the production build for each configured browser; Firefox/WebKit were not rerun locally for this repair.

## Release priorities

1. **Completed:** repair the CBH renderer's loss of root alternatives and rebuild/test both native-format routes; explain known metadata omissions in successful import notices/reports.
2. Preserve supported native metadata, starting with Annotator; broader proprietary-format coverage remains incomplete.
3. Complete player/opening preparation, richer database cleanup and material/theme searches before claiming ChessBase-like preparation breadth.
4. Treat repertoire management, tablebases, engine matches and advanced publishing as remaining features. Describe the current release as a browser chess database and analysis workbench with experimental ChessBase-format import.
