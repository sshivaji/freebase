# Freebase desktop-workbench comparison

Audit started 2026-10-12. This is a release worklist, **not a claim of full HIARCS or ChessBase compatibility**. The target is an independent, client-side, open-source workbench. No proprietary code, artwork, engines, databases or manuals are included.

## Current assessment — October 13, 2026

The browser workbench covers PGN database, editing, indexed search, book and engine-analysis workflows. This historical comparison records the October 2026 development snapshot.

The most useful additions are recoverable/undoable study editing, richer indexed filters and exact player selection, book creation/editing/merging, timed and hidden-line practice, full engine-line saving, move hover diagrams, multi-game printing, faster reusable reference statistics, Scoutfish C++/WASM pattern search, and player/opening preparation reports. The detailed matrix and limitations below take precedence over a broad “desktop equivalent” description.

### Remaining release checks

| Check | Current result / next action |
| --- | --- |
| Core regression | After Scoutfish integration, Chromium passed all 156 checks. Firefox and WebKit each passed 20 affected search/import checks and the built-app pattern workflow, in addition to the earlier full 149-check suites and subsequent engine checks. Dated evidence is recorded below. |
| Independent source tree | Clean tracked-file copy installed, built and tested outside ChessFighter. A custom `/release-check/` static prefix passed import, replay, search, reload, engine and book checks. |
| Large local collections | Persistent Chromium imported the 724 MB reference with its new Scoutfish index in 13.64 seconds; a first full-database pattern scan took 7.20 seconds. Very large private-session imports still hit storage/file-read limits; partial progress is preserved. |
| Proprietary compatibility | The ChessBase 13 audit's root-variation loss is repaired in the source and rebuilt WASM, with full fixture-tree comparisons and import/search/replay/reload checks. Annotator and other extra metadata remain unsupported and are explained in import notices/reports. HCE/2CBH/CTG support is absent. See [the version 13 audit](CHESSBASE13_AUDIT.md). |
| Public account imports | Success/error/cancel fixtures pass. Live Lichess/Chess.com requests encountered upstream failures during this run; recheck service availability before release. |
| Source and notices | Engine sources, networks, build recipes and licenses are included. Exact Stockfish binary reproducibility remains unverified; do not remove this qualification. |
| Accessibility | Keyboard, dialogs and responsive layout have automated coverage. A broader assistive-technology and localization review remains open. |

### Next functional parity work

The matrix below records capabilities and gaps at the time of the comparison.

1. Reliable CBH import and everyday editing: root-variation/metadata fidelity, easy annotation and position symbols, resuming the last viewed game and expanded Undo/Redo.
2. Database cleanup: reviewed player aliases, recoverable game deletion and duplicate annotation-tree merging.
3. Preparation: the first P1/P3 delivery supplies per-color opening dossiers and historical reports. Career/opponent history, model lines/plans, novelty, bulk ECO classification, performance estimates and themes/endgames remain. These take priority over advanced search.
4. Analysis/practice: resumable jobs, threats, best-move insertion, explanations, book-driven play and coaching controls; optional online tablebases rather than required local files.
5. Training: persistent progress, spaced repetition and grading; separate CTG-reading and Maia browser feasibility work.
6. Search: name completion and later material/pattern/sequence/result-set extensions. Scoutfish mainline masks and sequences are implemented; similarity, variation sequences and full CQL remain work.

Additional database formats, native ChessBase writing, encryption and new publishing/integration features are outside the current roadmap. Existing exports/imports remain available.

Cloud subscriptions, commercial data, hardware integration and launching native UCI executables are separate architectural or licensing decisions; they are not silently counted as implemented browser features.

## References and evidence

- Installed reference: **HIARCS Chess Explorer Pro 1.4 for macOS**, inspected through the actual application. The local review from October 11 includes replay, header search, clipboard transfer, engine options, position setup and saved Stockfish game analysis. The October 12–13 audit reuses those observations and checks additional workflows. Private screenshots/fixtures stay outside the distributable project in `var/hiarcs-web-review/`.
- [HIARCS manual](https://www.hiarcs.com/hce-pro/manuals/mac/HIARCS-Chess-Explorer-Pro.pdf), including its linked HTML topics. The manual's version labels are older than the installed app; differences must be recorded rather than assumed away.
- Installed Windows reference: **ChessBase 13.15.0.0**, inspected and exercised from WSL on October 13. Original synthetic PGNs were opened in both apps and copied into a new CBH database and CBV archive. The [version 13 audit](CHESSBASE13_AUDIT.md) records direct observations, conversion failures and regression results. The installed English version 13 manual supplies the broader feature inventory.
- [ChessBase 18 manual](https://help.chessbase.com/CBase/18/Eng/eng_content_static.html). Earlier version 18 comparisons remain documentation-based; the installed version 13 audit does not establish version 18 compatibility.
- Freebase unit, browser, native/WASM comparison and real-reference import tests. A test validates its stated cases, not every possible database or browser.

Status: **Working** = implemented with relevant automated or recorded practical evidence; **Partial** = a narrower workflow exists; **Missing** = not implemented; **Boundary** = needs a different architecture, proprietary access, or explicit separate scope. The evidence below identifies what was tested; a Working row does not imply compatibility with every proprietary format or every browser storage mode.

## Feature matrix

| Area / capability | Current Freebase status | Evidence or gap to resolve |
| --- | --- | --- |
| Create, rename, delete databases | Working | Browser storage; deletion confirmation; original files untouched. |
| Recoverable game deletion / Trash | Working | Selected games move to persistent Trash, excluded from search, trees, statistics and database exports. Restore original PGN, headers, annotations and game IDs with newer revisions in both backends; permanent deletion requires confirmation and removes native PGN bytes. Storage failure rolls back; cancellation preserves completed batches. Whole-database deletion remains permanent. |
| PGN import, comments, NAGs, nested variations | Working | Legal replay, legacy encodings, large-file tests. |
| CBH/CBV reading | Partial | Rebuilt C++/WASM conversion preserves all seven ChessBase 13 fixture move trees, including first-move alternatives, nested comments, NAGs and FEN starts. Eleven ordinary audit checks cover both formats, both storage backends, variation search and UI replay/reload. Annotator and other extra metadata are omitted with an explicit notice and downloadable report. No native database editing or complete proprietary-format fidelity. |
| HCE, 2CBH, CBZ, SCID formats | Missing | Must not advertise these as supported. |
| EPD position collections | Partial | Background import of one position per line; legal PV/best/predicted/supplied moves, comments, identifiers, clocks and White-perspective evaluation conversion. Raw opcodes retained in PGN metadata; invalid records reported. Current position/continuation exports as EPD. No EPD engine-test scoring or collection export yet. |
| Save, replace, save as new game | Working | Remembered working-database picker, creation without leaving the displayed game, protected reference destinations, revision checks and save/reopen browser tests. |
| Multiple database workspaces | Working | Current game, filters, sort and list page retained separately per database during the session. |
| Copy/paste one or several games | Working | Five-game transfer and denied-clipboard fallback tested. |
| Clipboard game merge / merge selected games | Working | Paste several PGNs or merge up to 100 selected games into the displayed study; original main line/notes kept; atomic validation and Undo. Does not reorder transpositions. |
| PGN export: game, selection, filter, entire database | Working | Global filtered sort order verified for both storage backends, across segment/page boundaries; selected export follows displayed sort. |
| Undo / redo edits | Working | Default 500 edits and shared estimated 32 MB history budget; configurable 100–2,000 edits / 8–64 MB. Both ordinary edits and whole-game analysis use the same budget. Navigation excluded; save revisions preserved. Preferences persist, while snapshots reset on reload/new game. Ctrl/Cmd-Z, Shift-Z/Y and toolbar controls. |
| Automatic recovery of unsaved work | Working | IndexedDB drafts after a 400 ms edit debounce; explicit restore/discard. Conflicting saved revisions restore as a new game. Last edited position retained. |
| Game navigation: arrows, variation choice, automatic/wheel replay | Working | Default/chosen continuation, clickable notation, keyboard tests; optional mouse-wheel replay confined to the board. Replay interval 0.5–5 seconds; stops at branch end and pauses on manual navigation, editing, dialogs, database switches and hidden tabs. |
| Previous/next game, history, random/numbered game | Working | Filtered/sorted navigation, first/last/random and page-boundary tests; 20 recent games per database in the current session. The last saved game and mainline/variation position resume after refresh/reopening, including the chosen continuation. One browser-local bookmark; unavailable records start fresh, changed lines stop at an existing ancestor. |
| Annotate after a move, move/position symbols | Working | One-click move-quality buttons, separate position assessment including unclear/advantage/winning glyphs, Alt+1–6 shortcuts and independent clear/replace. Other imported NAGs/comments are preserved; Undo/Redo and mainline/variation save/reload/PGN checks cover these edits. |
| Annotate before a move, diagram insertion | Partial | Before-move editor and undoable diagram markers, inline boards and print diagrams. PGN has limited distinction between preceding/trailing mainline comments; Freebase diagram markers use a preserved comment extension. |
| Variation promotion, reordering and removal | Working | Promote branch, move variation up/down, delete selected continuation, truncate and remove all sidelines; undoable. |
| Null move / threat-analysis branch | Working | Insert hypothetical pass outside check; preserves PGN diagrams, engine history after the pass and Undo. |
| Remove comments, symbols, variations; truncate | Working | Edit moves menu; compacted tree IDs prevent detached moves from leaking into indexes. Start game from the displayed position keeps subsequent branches, sets the FEN and supports Undo. |
| Collapse branches / readable long notation | Working | Fold each branch or all sidelines; selecting a hidden branch reveals it for replay. Optional remembered White/Black columns retain comments and full-width sidelines; not an ECO variation table. |
| Arrows and square highlights | Working | Standard PGN cal/csl directives saved per position; drawings follow replay and support Undo. |
| Visual position setup | Working | Piece palette, clear/start/current, side, castling, en passant, clocks, move number, FEN and validation. Black-to-move/promotion setup covered. |
| 2D/3D appearance, flip, promotions | Working | Remembered rendered Staunton style; all promotion pieces tested. |
| True rotating/ray-traced 3D board | Boundary | Current 3D option uses rendered pieces, not a 3D scene. |
| Copy FEN, board image, previous moves | Partial | FEN, self-contained SVG/PNG diagram downloads with orientation/annotations, and PGN clipboard export through the displayed branch. Board image clipboard writing is not implemented; downloads are available. |
| Indexed player/event and header search | Working | Substring indexes, optional exact player names, either-color player pairs, separate White/Black rating ranges, site/round/annotator/source, filters and global sorted pagination. Older native catalogs use header dictionaries for the added fields without reading PGN. |
| Exact position search with transpositions | Working | Native/WASM agreement, variations and final positions tested. |
| Material / pawn-structure search | Partial | Exact structures plus Scoutfish piece/square masks, required empty squares, exact material and material-value imbalance. Required placements can be taken from the board. Arbitrary material ranges and similarity remain absent. |
| Scoutfish move-sequence and pattern search | Working | Actual C++ query parser/condition evaluator compiled to WASM. Mainline piece masks, last moves, ordered sequences, consecutive streaks, FEN starts, promotions and matching-position replay. Header filters, sorting, saved searches, exports and cancellation compose with the query. Native/WASM and browser evidence below. Full CQL and annotated-variation sequence search are absent. |
| Attack/manoeuvre/sacrifice/theme search | Partial | Geometric attacker/target masks and move sequences available through Scoutfish. Pins do not remove geometric attacks. Automatic sacrifice, profitable-capture or thematic classification is absent; this is pattern matching, not engine evaluation. |
| Save searches, filter union/intersection | Partial | Named searches retain filters and sort order across visits and can be applied to any database. Explicit unions/intersections of separate result sets remain absent. |
| Reference database opening tree | Partial | Reference selection; Elo/date and game-list filters; per-move frequency/White score; matching list preserves filters. Hover diagrams preview each candidate without moving the board. Optional per-move mover-rating averages and latest year are available; performance estimates remain absent. |
| Player index and preparation dossier | Partial | Searchable player picker in Preparation, with mouse/keyboard selection and per-color game counts; selecting a name in Players also fills Preparation. Per-color ECO repertoires support dates, ratings, reviewed aliases, reference frequencies, results and linked games. Position restrictions include transpositions; board-tree exploration retains report filters. Career/rating history and engine-assisted plans remain absent. |
| Historical opening reports | Working | Common opening families by default, with an ECO-detail view. Before/after frequency and W/D/L for a player or all games; missing/invalid ECO tags are classified from named main-line positions. Family, ECO and period counts link to matching games. Unknown years, unfinished results and unclassified custom positions remain explicit. Novelty detection is absent. |
| Tournament index, crosstables, event stats | Partial | Event-name index with dates/counts, exact-name filtering and clickable result crosstables for filtered games. No inferred event editions, Swiss pairings, or tournament tie-breaks. Grid limited to 32 players/10,000 games; larger sets show paginated standings. |
| Duplicate management | Partial | Review exact copies or matching full mainlines, starting positions, known players and full dates. Merge comments, symbols, variations and reviewed headers; retain originals in Trash for Undo. All/filtered scans support progress/cancellation and revision checks on both backends. Initials, shared opening prefixes and differing move orders remain separate. |
| Bulk header editing / database cleanup | Partial | Set/clear supported metadata across selected, filtered or all games. Preview scope, progress/cancellation, index updates and revision conflicts; moves/notes preserved. Player-identity merging, arbitrary tag cleanup and near-duplicate repair remain absent. |
| Opening book browsing | Working | Polyglot plus cached MillionBase-derived book; clickable legal moves. |
| Create/edit/export an opening book | Partial | Native PGN-to-Polyglot build from all/filtered/selected/current games; length/frequency/variation settings; background worker and cancellation; saved local books, download and removal. Local Polyglot copies support legal move additions/removal, zero/changed weights, and combining books in a cancellable worker. CTG tournament annotations, automatic book learning and retro/transposition displays remain absent. |
| CTG/HBS proprietary book formats | Missing | No decoder; do not imply compatibility. |
| Automatic opening names / ECO classification | Partial | 3,865 CC0 named positions; branch-aware transpositions; optional header update. Preparation derives missing/invalid ECO from the main line without changing headers. Whole-database header reclassification and novelty detection remain absent. |
| WASM UCI engine selection and MultiPV | Working | Stockfish Lite/full, Berserk, Stormphrax, Reckless browser tests. |
| Arbitrary native UCI executables | Boundary | Browser cannot spawn local executables; needs WASM port or optional separate bridge. |
| Engine parameters / defaults | Partial | Depth, MultiPV/hash plus discovered UCI spin/check/combo/string analysis options with range/type validation, saved per engine and reset. Browser-incompatible options explain their constraints. Arbitrary binaries, file/network paths, threads, Chess960 and ponder are unavailable. |
| Hover diagrams and clickable continuations | Working | Engine PVs, notation branches, reference-tree moves and opening-book moves. Orientation, keyboard focus, dismissal, special moves and null-move diagrams tested. |
| Analyze game / selected / filtered games | Working | Move range, side, depth/time limit, loss threshold, alternatives, checkpoints, cancellation and White-perspective scores. No automatic resume after closing. |
| Evaluation graph | Working | Reads saved White-perspective evaluations. |
| Analysis lock, compare engines, persistent cache | Working | Lock position while replaying; optional independent second engine; insert PV at its analyzed node. Insert only the top candidate's first move or save the full PV with its root score while keeping the board cursor fixed. Best-move insertion preserves the main line, supports Undo/Redo and rejects a deleted origin. Completed searches persist locally with engine revision, settings and full move history; up to 2,000 entries, refresh and clear controls. |
| Local endgame tablebases | Missing | No browser tablebase loader. |
| Play from a position | Partial | One-click untimed play plus a separate practice setup: either color, selected engine/skill, time per game with increment, pause/resume, resignation, PGN clock tags and save-as-new. History-aware draws/checkmate and timeout tested. No rating estimate, book opponent, ponder, staged time controls or exhaustive FIDE possible-mate timeout adjudication. |
| Engine matches / tournaments | Missing | Native HIARCS Basic/Advanced match dialogs inspected; Freebase has no round scheduler, alternating-engine matches, match book selection or adjudication settings. |
| Guess-the-move / repertoire training | Partial | Hidden-line practice from current/game-start position, chosen variation, either/both colors, hints, reveal, restart and recall score. Optional real-engine comparison of starting/attempted/saved positions. No spaced repetition, persistent training history, automatic engine-based grading or blindfold calculation mode. |
| Print/export annotated games or diagrams | Partial | Current-game and up-to-100 selected/filtered-game print previews, browser print/PDF, offline HTML, opening excerpts, contents links, SVG/PNG diagrams and optional annotations. Advanced typesetting and publishing services remain absent. |
| Live PGN URL / broadcasts | Missing | Lichess and Chess.com account imports exist, not live relay watching. |
| External electronic boards | Boundary | Not implemented; hardware/browser permission-dependent. |
| Cloud engines, proprietary online databases, shop/account services | Boundary | Not part of a client-only independent equivalent. |
| Multimedia lessons, correspondence workflow, translations | Missing | No claimed support. |
| Keyboard shortcuts, help, accessibility, mobile | Partial | Core replay, responsive boards and keyboard move entry in practice; modal focus containment/return and Escape handling tested. Broader assistive-technology audit and localization remain pending. |

## Priority order for this run

1. Complete the feature inventory against both manuals and actual HIARCS observations; baseline regression run.
2. Fix everyday editing gaps: undo/redo, merging and manipulating variations, annotations, position setup, navigation and recoverable work.
3. Improve analysis/book/database workflows with targeted regression tests and realistic large-data checks.
4. Check standalone install, licenses/source artifacts, public-release documentation, production build and supported browsers. Commit tested changes separately from the parent application's unrelated work.
5. Record remaining parity gaps explicitly. Do not publish the app as feature-complete while known gaps remain.

## Deferred: historical database and public weekly distribution

The combined historical corpus remains postponed. The desired corpus is a historical seed through the start of TWIC, then weekly issues to the present, or a deduplicated MillionBase + TWIC combination. Investigate [En Croissant's catalog](https://encroissant.org/docs/assets/databases) and each upstream license, date coverage, corrections and overlap policy. Free download does not itself establish permission to mirror a database.

For the later request to test Freebase on a laptop without Mega Database, the local Vite launcher now downloads the latest official TWIC issue on startup. Verified PGN bytes are imported/indexed by the browser into a dedicated reference database. Completed issues are not reimported, interrupted batches can resume, and existing workspaces are preserved. The personal cache is ignored by Git and excluded from static output. This does not supply historical coverage, a combined updating collection, or permission to mirror TWIC publicly.

Evidence collected so far: [TWIC](https://theweekinchess.com/twic) has weekly PGN downloads and a copyright notice, but no redistribution grant was identified; [Lumbra's current site](https://lumbrasgigabase.com/en/) identifies CC BY-NC 4.0 for its main collection and separate CC BY-SA Lichess data; [Lichess](https://database.lichess.org/) distinguishes CC0 online games from CC BY-SA 4.0 broadcasts. The existing [OOBS sample](https://github.com/nguyenpham/oobs) explicitly covers its sample data under MIT; that permission is not automatically a license for arbitrary MillionBase PGN files. No new database redistribution, outreach or public deployment is authorized by this audit.

## Running evidence log

- Latest-issue startup download (2026-10-13): 5 source/cache validation tests and 6 browser TWIC tests pass, plus all 7 reference-write regression tests. Full unit suite: 140 passed / 3 optional native checks skipped. Build passes. A fresh isolated browser imported the official TWIC 1666 PGN (9,211 games, zero rejections) in about 2.4 seconds; the production preview imported it from the private launcher cache in about 2 seconds. Player search returned Aronian's four games; replay and reopening the saved issue passed. The archive table lists 8,734, but the downloaded file independently contains 9,211 Event/White headers; Freebase displays the actual imported count. Windows/WSL execution still needs confirmation on the other laptop.
- Baseline: 44 unit tests passed; 2 optional native checks skipped. Production build passed.
- Browser regression moved to its own default port, 5187, and isolated profiles, leaving the user's application on 5186 alone.
- Baseline browser suite: 81 passed; one timing-dependent import test corrected to hold at a committed batch until Stop. Expanded suite reached 86 passed / 4 test-expectation failures (notation buttons, auto-closing menus, updated setup); all four were corrected and the affected 18 tests passed on the upgraded toolchain.

- Subsequent targeted browser checks: 6 merge/edit/position-lock/comparison tests passed; 5 engine-hover checks passed; 2 reference-filter tests passed against both storage backends.
- Release dependency audit: Vite 7.3.7, React plugin 5.2.0 and Vitest 4.1.11; npm audit reports zero known vulnerabilities. Node requirement is 20.19+ or 22.12+ on those supported major lines.
- Stockfish source: pinned npm gitHead source archive, all three checksum-verified NNUE files, license and build recipe are now served beside its binaries. Other engine source downloads remain included. Byte-identical Stockfish rebuilding is not yet verified.

## Detailed manual references for implemented workflows

- [ChessBase merge](https://help.chessbase.com/CBase/18/Eng/merge_games.htm): combine source branches while keeping the target's main line. Freebase accepts identical roots/current positions; it does not rewrite move orders to merge transpositions.
- [ChessBase position setup](https://help.chessbase.com/CBase/18/Eng/000007.htm): palette, side and rights; Freebase uses a legal-position editor and FEN import.
- [ChessBase reference filters](https://help.chessbase.com/CBase/18/Eng/reference_search_with_filters_.htm), [HIARCS tree](https://www.hiarcs.com/hce-pro/manuals/mac/TreeExplorer.html): filter the statistics and the associated games together. Freebase's rating threshold is explicitly the average of both ratings.
- [ChessBase notation folding](https://help.chessbase.com/CBase/18/Eng/folding_and_game_hints_notatio.htm) and [commenting](https://help.chessbase.com/CBase/18/Eng/commenting_functions.htm): reversible editing and readable variations.
- [ChessBase engine workspace](https://help.chessbase.com/CBase/18/Eng/engine.htm): Freebase supports two browser engines and a shared locked position; arbitrary desktop executables remain outside a pure browser architecture.
- [Lichess opening names](https://github.com/lichess-org/chess-openings/tree/a6189a30dc273ccb21fc2536a9a2fefd5592a67a): CC0 data, legally replayed and pinned locally. No commercial opening classification database is bundled.

## Additional ChessBase workspaces and explicit gaps

The [ChessBase 18 contents](https://help.chessbase.com/CBase/18/Eng/eng_content_static.html) includes more than a database reader. These items remain visible in the release backlog rather than being implied by a general “parity” label:

| Workspace | Unimplemented or narrower capabilities |
| --- | --- |
| Board and notation | ECO variation-table notation boards, custom fonts/themes, attack overlays, animated threats, user bookmarks and critical-position markers. Ordinary/automatic replay, a two-column mainline, and saved diagrams are available. |
| Database indexes | Annotator/source/team indexes, thematic classification keys, endgame classification, game-quality medals and bulk player-name correction. Current metadata indexes are for search, not these editorial catalogs. |
| Search | Scoutfish now covers piece/square masks, empty squares, ordered/consecutive move patterns and geometric attacks on main lines. Sacrifice classification, material ranges, rating differences, time-control predicates and similarity search remain missing. This is not full ChessBase search or CQL compatibility. |
| Analysis | Resumable analysis jobs, engine-vs-engine matches, local tablebases, engine-produced verbal annotations, tactical classification and cloud engines. UCI options supported by the browser builds, local whole-game analysis, two-engine comparison and completed-search caching are implemented. |
| Repertoire | Dedicated repertoire identity, inclusion/exclusion rules, novelty reports, opening surveys, model plans and spaced-repetition review. A database of annotated repertoire PGNs is supported, but the desktop HPM product is not ported here. |
| Training | Hidden-line recall scoring is implemented; repertoire scheduling, blindfold calculation and lesson authoring remain absent. Playing from a position is a separate existing feature. See [Replay Training](https://help.chessbase.com/CBase/18/Eng/replay_training.htm). |
| Publishing | Advanced typesetting, ebooks, live-web publication, QR diagrams, multimedia and correspondence tracking. Current/selected/filtered-game print, offline HTML and diagram exports are local. |
| Platform | True 3D rendering, electronic boards, desktop file associations, proprietary formats/services and localization. Some require browser-specific adapters; others are outside an independent client-only app. |

Relevant detailed references: [printing](https://help.chessbase.com/CBase/18/Eng/page_setup___print_games.htm), [diagram annotations](https://help.chessbase.com/CBase/18/Eng/diagrams_within_notation.htm), [saved searches](https://help.chessbase.com/CBase/18/Eng/saving_searches.htm), [database indexes](https://help.chessbase.com/CBase/18/Eng/games_indexes.htm), [engine parameters](https://help.chessbase.com/CBase/18/Eng/engine_parameters.htm).

### October 13 follow-up checks

- Book UI: 9 checks passed across building, frequency/length settings, variations, persistence, downloads, cancellation, chunk boundaries, and the existing default-book workflows.
- Print: annotated-game preview, optional branches/comments, saved diagram markers, SVG and actual rendered PNG downloads passed. Imported HTML-like comments are escaped.
- Saved searches: restored filters/sort order across reload and another database passed. The global menu-close handler was narrowed to menus so form sections stay open.
- Statistics: exact event filtering and crosstable replay passed on both storage backends; unfinished/unknown results no longer count as losses. Large player lists are paginated.
- Full Chromium regression after storage compatibility fixes: **101 passed** (2.2 minutes). Unit suite: **65 passed**, two optional native-only checks skipped; separate native/WASM agreement: **22 passed**. Production build passed.
- Large book benchmark: the 724,135,234-byte local PGN produced 475,882 retained positions and 648,080 moves in **66.91 seconds**, using one parsing worker, 20 moves per game and minimum frequency 3. The portable book is 10,369,280 bytes. 803,960 games passed legal replay; 6,545 were rejected. A 20 ms main-thread timer ticked 3,345 times. This measures the file-to-book path, excluding initial database import/export, on the development Mac; it is not a performance guarantee for other devices.
- The real-file boundary audit found an embedded UTF-8 BOM. The parser now treats BOMs between games as whitespace and does not invent an empty game; headerless games, repeated results, trailing annotations and variations have regression coverage. The source PGN was not changed.

### Standalone and browser checks

- Cross-browser regression: **38 core-workflow tests passed in Firefox** and **38 passed in WebKit** after the fixes below. These are Playwright browser builds, not a claim to have certified every Safari/Firefox version or mobile device.

- A clean copy containing only distributable Freebase files completed `npm ci`, unit tests and production build outside ChessFighter. Six production UI checks passed: import/variation/search/transfer/export, actual Stockfish analysis, CBH/CBV conversion, printing/images, and both board styles/promotions.
- WebKit testing found Blob persistence failures in its ephemeral store. A capability probe now selects bounded ArrayBuffer records where necessary, while Chromium/normal storage retains efficient Blob handles. Original Blob records remain readable without migration. Errors report the failed IndexedDB request instead of an empty message.
- The slower storage path exposed a create-database/Paste race; database creation now disables dependent actions until the destination is active. Cross-browser engine tests exclude local `blob:` URLs from external-network checks and wait for Chessground animation frames during synthetic drag gestures.

### Additional actual HIARCS inspection

The October 13 session opened the installed application's Board, Notation, Moves, Engines and Advanced preference screens and inspected screenshots plus accessibility trees. Cancel closed preferences without applying changes. The isolated `overnight-editing.pgn` fixture was used for replay; no personal game data was changed. Screenshots remain private.

Observed details now represented in the gap list: mainline notation columns; independent notation/print fonts and figurines; blindfold piece visibility; material balance; move-completion and drag-quality hints; configurable variation popup/replay interval/animation; evaluation-symbol thresholds; engine resources/auto-start/analysis cache; tablebase directories; language, electronic-board detection and clipboard-diagram options. Seeing a setting does not establish that every underlying workflow was tested. Desktop interaction used the running macOS GUI through accessibility and window capture, not a headless native application.

### Saved engine searches

- Actual Stockfish searches survive reload and are reused with the engine download blocked. Explicit refresh attempts a new search; clearing the cache permits a fresh search. This workflow passed in Chromium, Firefox and WebKit.
- Cache keys include the engine revision, root and entire move history, depth, MultiPV and hash settings. Equal final FENs reached through different repetition histories do not share results. Cached PVs must replay legally. Optional storage failures fall back to normal analysis.
- Unit suite after this change: 67 passed, two optional native checks skipped; production build passed. The cache is bounded to 2,000 entries. It does not resume incomplete analysis jobs.

### Replay and clipboard follow-up

Automatic replay, optional mainline columns, copying the route through a selected variation, and making the displayed position a new study root are implemented. Four browser workflows passed in Firefox and WebKit; three replay/layout checks passed in Chromium, alongside the earlier five editing checks. Unit suite: 69 passed, two optional native checks skipped; production build passed. HIARCS Edit-menu behavior was checked against manual pages 37–43. ChessBase's [score sheet](https://help.chessbase.com/CBase/18/Eng/score_sheet_notation.htm) and [opening table](https://help.chessbase.com/CBase/18/Eng/table_notation.htm) are distinct layouts: Freebase's two-column option does not implement the latter.

### EPD and mixed-file imports

- [PGN/EPD specification, section 16.2](https://www.saremba.de/chessgml/standards/pgn/pgn-complete.htm): EPD's four board fields and optional operations are converted to position-based PGN studies. Supplied `ce` scores are converted from the moving side to White's perspective and labeled as EPD evaluations, not fresh engine analysis. Unknown opcodes remain in the `EPD` header. Export uses the displayed board/continuation rather than stale imported opcodes.
- Import/replay/search/reload/export passed in Chromium, Firefox and WebKit. Additional Chromium checks passed for mixed CBV + PGN + EPD import and existing CBH/CBV conversion. Selecting multiple ChessBase roots now reports the ambiguity instead of silently taking the first. A ChessBase conversion preserves other selected text files.
- The seven EPD unit checks cover byte/encoding boundaries, rejected-record recovery, castling, en passant, underpromotion, malformed operations, legal PVs, clocks, evaluation signs and export. Unit total: 76 passed, two optional native checks skipped; production build passed.
- Actual HIARCS follow-up: opening the isolated EPD fixture through macOS Open produced an unsupported-format dialog in the installed 1.4 application, despite EPD being listed in manual page 61. This does not establish whether an alternative import route or another release supports it. The discrepancy is recorded rather than treating the manual as observed behavior.

## Detailed HIARCS menu gaps

The installed app and manual contain smaller workflows that the broad matrix alone could obscure. These remain release work items:

| Manual section | Remaining differences |
| --- | --- |
| File, pages 35–36 | Separate WorkBase/Played Games/Engine Games archives, reloadable live PGN URLs, and explicit close/reopen workspace history. Selected/filtered-game printing is now implemented. Unsaved draft recovery is available, but is not the same archive workflow. |
| Edit, pages 37–43 | Image-to-clipboard, unlimited edit history (Freebase keeps 100), one-command insert-best-move while keeping the cursor fixed. Full-PV insertion with a labeled root score and fixed cursor, prefix copying and starting a game at the displayed position are implemented. |
| View, pages 44–45 | Saved dock/pane layouts and threat display. Hidden-line game practice is implemented. Browser fullscreen exists at the browser level; there is no separate app layout preset manager. |
| Game and Play, pages 47–50 and 96–98 | Game browsing back/forward stacks, mail integration, rated/adaptive play, staged time controls, ponder/book selection, move-now/hint/coach, switching sides during play, draw offers and match archives. Basic untimed play and separate timed practice with color selection, increment, pause/resume, resignation and save-as-new are implemented. |
| Database, pages 51–52 and 107–110 | Reverse filter, add/intersect search results, broader near-duplicate matching, player-identity merging and arbitrary tag cleanup remain incomplete. Reviewed duplicate annotation merging, selected/filtered/all-game metadata correction and persistent game Trash with restore/permanent deletion are implemented. There is no whole-database recovery or general database compaction command. |
| Header search, pages 92–93 | Name autocomplete, wildcard names and variation/comment-specific filters. Mainline game-length bounds are implemented. Either-color player pairs, per-color rating ranges and site/round/annotator/source filters are now implemented. |
| Preferences | Print/notation font controls, blindfold/material display, move-completion/drag-quality hints, configurable annotation thresholds, language selection, tablebase directories and hardware adapters. Replay interval is now available in More. |

### Engine option inspection and checks

The actual WASM engines were queried for their advertised UCI options. The editor renders supported scalar types and validates before sending commands. Fixed browser resources, bundled network paths, unsupported variants and output-suppressing modes cannot be changed through this editor. Reckless currently advertises only MultiPV, already covered by the main controls; the UI says there are no additional adjustable parameters.

Saved advanced parameters apply to live and whole-game analysis. Practice retains its separate strength control. Engine W/D/L, when supplied, is converted to White's perspective and labeled separately from human outcome estimates. Cache keys now include all parameter overrides. Reused engine instances restore defaults when an override is removed.

Validation: 18 Chromium checks passed, covering all five real engines, options, cache, repeated searches, whole-game annotation, practice and load-error recovery; the two new option workflows also passed in Firefox and WebKit. Unit total: 80 passed, two optional native checks skipped. Production build passed.

### Batch metadata updates

Selected, filtered and all-game header editing is available for player names/ratings, event, site, date, round, ECO, opening, annotator and source. Position/result-changing tags are excluded. Changes update PGN, header indexes, fingerprints and position-index revisions together per batch. Selection membership is frozen before changing a filter field. No-op edits do not advance revisions. Another tab's stale game cannot replace the updated record; unsaved editor analysis remains intact.

Six workflows passed in Chromium, Firefox and WebKit: both storage backends, UI scope/current-position preservation, row and native cancellation, and unsaved-analysis conflict handling. The unit suite passed 83 tests (two optional native checks skipped); production build passed.

In an isolated persistent Chromium profile, the 724,135,234-byte `merged_2500.pgn` imported 803,960 accepted games in 12.9 seconds (6,545 rejected records). Setting Annotator on all accepted games, including rebuilding indexes, took 119.1 seconds; all 803,960 remained accessible. A 20 ms page timer continued throughout. These are this machine's measurements, not a universal speed guarantee. The same large import in an ephemeral profile failed after roughly 630,000 records with a Blob/fetch error; large private-mode storage remains a release limitation requiring further investigation. No original file or user browser profile was modified.

### Hidden-line game practice

The [HIARCS guess-the-move manual](https://www.hiarcs.com/hce-pro/manuals/mac/Guessthemove.html) and [ChessBase replay-training manual](https://help.chessbase.com/CBase/18/Eng/replay_training.htm) describe related but distinct training workflows. Freebase now hides a chosen continuation and lets the reader play or type moves, select a color, request a hint, reveal/skip, and restart. It preserves source annotations and reveals the relevant note after an answer. Null moves end the playable route. This is a documentation-based comparison for the training screen; the native HIARCS training screen was not successfully opened during this follow-up.

The recall tally is separate from chess accuracy. A different legal move can be compared with a bundled engine: searches use the full source history and display White-perspective evaluations for the root, attempted move and saved move, with individual depths. Results arrive as each search completes. No local rating or automatic error label is inferred from those finite searches. Source games are never mutated by attempts.

Five training workflows passed in Chromium, Firefox and WebKit, including board/keyboard input, selected sidelines, hints/restart, real Stockfish searches, engine-load recovery, modal keyboard focus and mobile Black underpromotion. The complete Chromium suite passed 121 checks; unit suite passed 85 with two optional native checks skipped. Production build passed. Desktop and phone-sized layouts were visually inspected in isolated browser sessions.

### Draw-state consistency

Board status and engine analysis now reconstruct the selected move history instead of checking only its final FEN. Threefold repetition is distinguished from a new study starting at the same position. Checkmate winner, stalemate, insufficient material and the fifty-move claim are shown separately. Untimed computer practice stops at a claimable draw and does not change the saved PGN result automatically; it is not a rated adjudication system. The repetition workflow and 15 engine checks passed in Chromium; repetition plus four replay workflows passed in WebKit. Three new unit cases and the production build passed.

### Extended header filters

The [ChessBase header-search manual](https://help.chessbase.com/CBase/18/Eng/000063.htm) and HIARCS manual pages 92–93 expose more criteria than the initial search panel. Freebase now searches a player or pair in either color, separate White/Black rating ranges, and site, round, annotator and source. These combine with date, event, result, ECO and position filters, global sorting, exports and saved searches. Rating ranges refer to the actual board colors; unknown ratings are excluded when a range is set.

Native catalogs store added header postings for new imports; older catalogs can match the existing compressed header columns without opening movetext. The row backend reuses its player indexes for either-color matching and retains only candidate IDs/order while scanning, rather than holding all matching PGNs. Wildcards, rating-difference and separate annotation-type filters remain gaps; game-length bounds were added in the follow-up below.

All four new workflows passed in Chromium, Firefox and WebKit, including an older-catalog fixture whose PGN body was deliberately unavailable. Six additional Chromium search/sorting/preset checks passed. Unit suite: 88 passed, two optional native checks skipped; production build passed.

### Local opening-book editing

The [ChessBase book window](https://help.chessbase.com/CBase/18/Eng/book_window.htm) supports move annotations and tournament inclusion; its [book properties](https://help.chessbase.com/CBase/18/Eng/000025.htm) include retro-moves and unplayed transpositions. These proprietary semantics are not equivalent to Polyglot weights. Freebase now exposes its format's own useful editing operations: add a legal move, change its integer selection weight, disable it with zero, or remove it at the displayed position. Changes produce a named saved copy; source files/books and other positions remain intact.

Combining local books adds duplicate move weights, scales all weights together at a position when needed, and resets opaque engine-learning fields in the merged copy. A worker reads bounded input blocks, validates key ordering and move encoding, and can be cancelled before saving. Edited copies preserve untouched learning fields; changed entries reset them. The default statistical book remains read-only.

Five unit cases cover key ordering, input/output chunk boundaries, duplicate scaling, deletion/zero weights, preserved source data, castling, en passant and Black underpromotion. Three new browser workflows passed in Chromium, Firefox and WebKit; two existing build workflows also passed in Chromium. The editor layout was visually inspected. Production build passed.

Large-book follow-up: combining the local 83,732,944-byte Polyglot book with itself took 2.09 seconds, producing 4,141,624 positions and 4,238,461 consolidated moves. Its starting position contained many repeated move entries. Replacing one-entry-at-a-time lookup with bounded reads and one decode per distinct move reduced that lookup to 34 ms in the follow-up measurement; probabilities include all repeated weights. Over-range aggregated weights are scaled together in the edit-copy form. A regression covers duplicate entries spanning input blocks. These measurements are machine-specific.

### Large private-session import limit

An isolated private Chromium import reproduced a failure with approximately 2.03 GB in saved PGN, index and catalog blocks, plus filters and pending batches. This is consistent with [Chromium's documented Blob memory limits](https://chromium.googlesource.com/chromium/src/+/master/storage/browser/blob/README.md), but does not prove every file-read failure has that cause. A forced ArrayBuffer-storage experiment also failed and is not shipped as a fix. Regular persistent-profile import remains the validated route for this large fixture.

Import errors now state the number of successfully saved games and give relevant storage/file-read recovery guidance. Completed batches remain usable. A deliberately aborted second native storage transaction preserved the first three fixture games across reload and search in Chromium, Firefox and WebKit. A unit check covers error categories. This improves recovery; it does not remove browser storage limits.

### Navigation follow-up

**More → Go to game number** opens a numbered result in the active filter/sort order and brings its list page into view. It does not confuse this result number with a permanent database identifier. **More → Mouse wheel replays moves** opts into wheel/trackpad replay over the board, following the selected variation; ordinary page/notation scrolling and dialogs keep their normal behavior. The preference persists. [ChessBase's miscellaneous-options manual](https://help.chessbase.com/CBase/18/Eng/001538.htm) describes the comparable wheel setting.

Seven browser navigation/replay checks passed in each of Chromium, Firefox and WebKit. Both native and row storage were checked for numbered navigation through globally sorted filtered results. The unit suite passed 95 checks with two optional native checks skipped.


### Computer practice and actual play-dialog comparison

The installed HIARCS **Play → New game** dialog was opened from the isolated audit fixture and inspected through both its accessibility tree and a captured screen, then cancelled. Observed controls include player name/rated play, engine/strength, internal book, ponder, time control, extra human time, saved clock times, color and starting position. This corroborates manual pages 96–98; observing those controls is not a claim to have tested a complete rated game.

Freebase now has **Engine → Practice options…**, alongside quick Play from here. Choose either side, a bundled engine, Stockfish skill where supported, and time per game with optional increment or untimed play. Engine startup does not charge the clock. Pause/resume cancels active search, resignation and game-ending states stop play, and save/download preserve new move clock annotations. A practice copy keeps the route to its starting position for repetition detection, removes future source moves, and records its start ply/FEN. Original games remain unchanged. Practice automatically accepts threefold/fifty-move draws; timeout handling is for unrated practice and is not a complete FIDE possible-mate adjudicator. Rated/adaptive play, book-driven opponents, staged controls and persistent match archives remain gaps.

The integration exposed a UCI correctness issue: reduced-strength engines can choose a `bestmove` different from their leading PV. Both quick play and the new dialog now use the validated UCI `bestmove`, including responses without an analysis PV, rather than playing the strongest PV by accident. Missing or illegal engine moves produce a recoverable error.

Four new workflows passed in Chromium, Firefox and WebKit: the computer moving first, separate-game save/download, clock pause/increment/expiry, mobile Black underpromotion, and engine-load retry. Fifteen existing Chromium engine checks also passed. Unit suite: 102 passed, two optional native checks skipped; production build passed. Layout inspection caught and corrected a desktop dialog-width overflow before release.


### Move previews throughout the workbench

The existing engine hover diagram now also serves notation moves, database-tree candidates and opening-book moves. A hover leaves the selected board position unchanged; a click still replays the move. Diagrams follow board orientation, remain reachable by keyboard focus, and dismiss on Escape, scrolling or selection changes. Hypothetical null moves show no invented last-move square.

Three added workflows passed in Chromium, Firefox and WebKit. Five existing engine preview checks and five replay/layout checks passed in Chromium, including castling, promotion, en passant, sideline navigation and automatic replay.


### Mainline length filters

Minimum/maximum played-move bounds are available under More header filters and persist in named searches. Length uses the stored, legally parsed mainline ply count rounded up to full move pairs; variations and untrusted `PlyCount` tags do not inflate it. A Black-to-move endgame starting at move 83 with three played plies has length two. Maximum zero finds position-only records. Native queries use existing catalog metadata rather than PGN reads.

Three workflows passed in Chromium, Firefox and WebKit, covering both database backends, position/header combinations, contradictory bounds, variations, FEN studies and saved zero-bound searches.

### Default-book persistence across browsers

Full-suite testing exposed CacheStorage entries disappearing on reload in Playwright WebKit's ephemeral profile. A minimal text-cache reproduction confirmed the behavior independently of the book loader. The existing Blob-storage capability probe now selects an IndexedDB ArrayBuffer cache in that storage mode, or when CacheStorage is unavailable. Existing cached files migrate only after successful persistence; a failed write retains the original and reports the book as available only for the current visit. Normal browser storage keeps its existing CacheStorage path.

All 17 book/import workflows passed separately in Chromium, Firefox and WebKit after the fix, including reload with book/network requests blocked, unseen-position lookup, corrupt-cache replacement, interrupted downloads, quota errors and failed worker recovery. Three unit checks cover migration failure/retry and exact bytes. Production build passed. Playwright WebKit's `setOffline()` also disables purely local Blob reads in a minimal reproduction, so the offline test blocks HTTP requests instead; this is a test-harness limitation, not evidence that ordinary Safari offline Blob reads fail.

### Printing selections and filtered results

The [ChessBase print-games settings](https://help.chessbase.com/CBase/18/Eng/page_setup___print_games.htm) include selected-game printing and opening excerpts. Freebase now provides **Database actions → Print selected games / Print filtered games**, preserving the current sort order and database game numbers. A contents list links to each game in the self-contained HTML; printed games start on separate pages. Comments, variations, marked diagrams and starting boards are optional. The first-moves setting counts pairs of plies from each game's own root, so position-based studies retain their original move numbers. Truncated games are labeled as excerpts.

Preparation runs in the database worker and can be cancelled by closing the dialog. A preview is bounded to 100 games, 8 MiB of source text, 15,000 move nodes and 200 marked diagrams; larger collections ask for a narrower selection rather than silently omitting games. This is a local print workflow, not an ebook-layout system. Four browser workflows passed in each of Chromium, Firefox and WebKit, including both database backends, sorted selections, filter membership, cancellation, count rejection, source preservation and the existing image exports. The new print unit case passed; desktop and phone-size previews were inspected.

### Reference-tree player ratings and dates

The optional **Player ratings and dates** control adds average mover Elo and latest game year. It averages the player who actually made the candidate move, omits unknown/zero/invalid ratings, and shows the number of rated games in a tooltip. Repeated occurrences of the same position/move within one game contribute only once. Filters apply to these columns as well as result counts. Native databases read their existing header catalogs and position indexes, without replaying movetext; the default compact view keeps its cached opening-tree path.

Four reference workflows passed in each browser, including both storage backends, White/Black mover changes, missing ratings/dates, repeated positions, filter changes and phone-width overflow checks. These are observed game statistics, not engine scores, move-quality estimates or predictions of a user's rating.

### Reference performance and final native-app observation

An isolated persistent Chromium run imported the unchanged 724,135,234-byte `merged_2500.pgn` in 12.75 seconds: 803,960 accepted games and 6,545 rejected records. The unfiltered starting-position tree took 98 ms. The optional rating/date calculation took 3.78 seconds there and 2.30 seconds after e4; 2500+ filtered statistics took about 3.7–4.1 seconds. A bounded 64-position cache reduced repeated queries to 0.3–0.9 ms on this Mac. Cache identity includes segment revisions, position and filters; changing position cancels obsolete searches. These figures do not promise the same performance on other computers.

The installed HIARCS Player Explorer was opened on the isolated `overnight-editing.pgn` fixture. Its actual screen showed player selection, per-color totals and a color-specific opening breakdown. Opening the Rating tab crashed HIARCS 1.4 (macOS crash report at 04:44:27 local time); that tab's behavior is not claimed as verified. No personal game files were edited. Screenshots and diagnostic details remain outside the distributable folder. The comparison continues to list rich player dossiers/rating history and identity merging as gaps.


### Exact player identity in the player index

Selecting a player now searches that complete name in either color, case-insensitively, instead of reusing the broad player/event search box. “Ann” does not select “Anna”, “Annabeth” or a tournament named Ann. The optional **Exact player names** header filter also works for either-color player pairs and is retained by saved searches. A new player selection replaces the old pair while retaining unrelated filters. Normal substring search remains available.

Seventeen targeted search/statistics workflows passed in Chromium, Firefox and WebKit. Both row and native backends were checked for exact names, whitespace, either-color pairs and saved filters. An additional check verifies switching from a pair to an individual player.


### Saving a complete engine line in place

**Save line** adds the entire legal PV, including moves beyond the 14-ply display preview, at its analyzed position. It keeps the user's displayed board position and existing main line/comments. The candidate's score, engine and depth are attached to its first move and explicitly refer to the preceding root position; they are not mislabeled as an endpoint evaluation or another candidate's best-play score. UCI score bounds reverse direction along with the score when converting a Black-to-move search to White's perspective. Illegal continuations are rejected atomically. The edit is undoable and persists with normal Save game / PGN export.

The real-engine workflow passed in Chromium, Firefox and WebKit, including locked-position replay, unchanged cursor, Undo, another candidate and exported notes. Twenty-one other Chromium engine/preview workflows passed; six existing workspace/preview checks passed in each other browser. Three unit cases cover long PVs, preserved source branches/notes, idempotence, atomic rejection and Black-perspective bounds.

### Public game-import availability check

An isolated browser reached the real Lichess and Chess.com public endpoints on October 13. Lichess's `sshivaji` export returned HTTP 404 even though its public user-profile endpoint was available; a minimal export request outside Freebase also returned 404. Chess.com returned an archive list for `hikaru`, but its latest listed month returned 404 in the browser, while an independent command-line request received a 403 challenge. These live imports did **not** pass. The UI reported the failures and did not create empty databases. Mocked success, cancellation and error workflows pass, but current upstream availability must be rechecked before advertising reliable account import. Manually downloaded PGN remains an alternative. No API workaround, account access or challenge bypass was attempted.


## End-of-run validation snapshot

- Full Chromium regression: **150 passed**, including the last engine-line addition.
- Full Firefox and WebKit regressions: **149 passed each**, followed by passing targeted checks for the final engine-line addition and existing lock/preview behavior.
- Standalone unit/native suite: **111 passed in 26 files**. Its native compiler checks were enabled; none were skipped in that run.
- Clean production copy: **18 public-interface checks passed in Chromium and WebKit** before the last small additions. A final custom-prefix production check exercised real engine analysis, Save line, default book loading, phone-width layout and no external requests in all three browser engines. Separate custom-prefix file-picker import/search/reload also passed.
- The final production workflow subset (six import/edit/engine/print/ChessBase conversion checks) passed in the independently rebuilt copy.
- Rebuilt `chess_db`, `cbh2pgn` and `uncbv` from the standalone vendored source using Emscripten 4.0.23. All six JS/WASM outputs matched the committed files byte for byte. **22 native/WASM agreement checks passed** against that rebuilt output. This reproducibility statement applies to these database components, not Stockfish.
- No user browser profile, original reference file or personal database was used as writable test storage. The development site remained on its existing port. Actual HIARCS review used isolated fixtures; ChessBase comparison used its published manual.

Private logs and screen captures remain outside `freebase/`. The full suites use generated fixtures and the real bundled WASM engines. Large-reference measurements, native desktop observations and external-API availability checks are separate evidence, with their limitations recorded above.


### Final native print and match-dialog inspection

In the actual HIARCS 1.4 application, **File → Print → Current game** opened the macOS print sheet. The sheet exposed page range, copies, paper/layout controls and a PDF menu. It was captured and cancelled without printing or writing a PDF. The adjacent menu also exposed printing the filtered games. Freebase provides its own HTML preview and delegates physical printing to the browser; this is similar workflow coverage, not identical typesetting.

The actual **Play → New engine match** Basic and Advanced tabs were also captured and inspected. They expose separate engines/books, optional rating limits, time controls, starting positions, rounds and alternating colors, plus analysis/clock recording, adjudication and event naming. The dialog was cancelled without starting a match or changing settings. These remain explicit Freebase gaps rather than being confused with its two-engine analysis comparison or human-versus-engine practice.

## Scoutfish integration — October 13, 2026

**Games → Find pattern…** now exposes the existing Scoutfish library through an actual C++/WASM port. The basic form accepts required pieces/square masks, empty squares, exact material, side to move and last-move alternatives; board pieces and pawn structure can be copied into the query. An advanced editor offers examples for ordered sequences, consecutive streaks, promotions and geometric attacks. Header filters run first, and matching results retain sorting, export and saved-search behavior. Opening a result jumps to the final matched step. Queries run locally with progress and cancellation.

New native-format imports generate a compact mainline index alongside the existing variation-aware exact-position index. Old databases build and retain it lazily; row-based databases cache per game. Game edits, reindexing, header changes and deletions keep indexes consistent. Rejected source records are excluded explicitly; an accepted game missing from a Scout index causes an error rather than silently incomplete results. Source PGNs remain unchanged.

The vendored source is from the installed Scoutfish fork at commit `0d2501a0536f0233e6856088eae34f65062960d1`. Its provenance, original-file hashes, licenses, patches and standalone build recipe are included. The port retains the C++ query parser, bitboards and condition evaluator, uses Freebase's shared legal PGN decoder, and fixes traversal for FEN roots, long games, overlapping streaks and retained sequence prefixes. Capture/promotion/castling matching and null-move state are tested. Native comparison means this adapted source compiled natively versus WASM, not an assertion of unchanged upstream behavior. An additional smoke query using the separately installed, unmodified Scoutfish executable agreed on the ordinary knight-placement case.

Validation:

- **138 unit/native checks passed in 27 files**, including 27 Scoutfish cases. Native and WASM compact indexes were byte-identical; pattern results agreed for the comparison queries. Expected-match assertions independently cover captures, disambiguation, promotions, en passant, castling, FEN roots, material, geometric attacks/blockers, ordered/overlapping sequences, null plies, a 1,201-ply game and rejected-record offsets.
- **156 Chromium browser checks passed**. **20 affected checks passed in Firefox and 20 in WebKit**, covering Scoutfish, header filters and bulk imports. Scout tests exercise row/new-native/older-native storage, sorted filtering/export, matching-position replay, edit invalidation, reopening, cache cleanup, saved searches, error reporting and cancellation.
- The production build passed. The pattern-builder/import/search/replay/saved-sequence workflow passed against the built static files in **all three browsers**. Desktop and 390-pixel layouts were visually inspected in an isolated browser.
- A persistent Chromium profile imported `merged_2500.pgn` (724,135,234 bytes) in **13.64 seconds**, including the Scout index: **803,960 accepted / 6,545 rejected**. First `Nd5` query: **7.20 seconds / 183,801 games**. Different `Nf5` query: **6.91 seconds / 95,406 games**. Three-step `f4`, `...d5`, `Pe5` sequence: **6.91 seconds / 10,752 games**. Shulman plus `Nd5`: **0.82 seconds / 27 games**. Reopening the worker reused the index, with **6.93 seconds** for `Nf5`. A 20 ms main-thread timer remained responsive (2,120 ticks across the run). These are observations on the development Mac, not device-independent promises; older databases incur a first-use build cost.

Limits: played main lines only, not annotated sidelines; no full CQL language, similarity search, arbitrary material ranges or automatic sacrifice classifier. Attack patterns are geometric, including pinned pieces, and do not establish tactical soundness. Check/mate SAN suffixes are ignored by move predicates. HIARCS/ChessBase parity remains incomplete; player dossiers, richer result-set operations, resumable analysis, engine matches and other matrix gaps remain on the worklist. Historical/TWIC distribution remains deferred.

## Annotation controls and best-move insertion — October 13, 2026

The notation toolbar now has one-click move-quality buttons and a separate position-assessment selector. Clicking an active move symbol toggles it off; move quality and position evaluation clear independently. Alt+1–6 uses the displayed symbol order and leaves input fields and dialogs alone. Existing comments, thematic NAGs and unsupported imported glyphs remain intact. Position assessments use conventional PGN NAG values, with an unclear-position glyph added to rendering; the values agree with the [python-chess PGN definitions](https://python-chess.readthedocs.io/en/latest/_modules/chess/pgn.html).

Each engine panel exposes **Insert best move** once it has a top candidate for its analyzed position. The action inserts one legal move, retains the replay cursor and existing main line, and supports Undo/Redo and persistence. Locked analysis uses its original move path; deleting that origin causes an explicit error. Repeated insertion reuses the existing move without adding an Undo step. Full **Save line** remains available for the complete continuation and its root evaluation.

Validation: **141 unit tests passed**, with three optional native checks skipped; the production build passed. Six affected Chromium scenarios passed against both development and production builds, including annotation round trips, mobile shortcuts, one-move insertion, deleted-origin rejection, real locked Stockfish/comparison analysis and full-PV saving. Ten existing editing/engine-preview scenarios also passed, covering variation edits, merging, setup, drawing persistence, promotions, castling, en passant and live previews. The mobile annotation layout was visually inspected at 390 pixels. CI includes the new workflows in its production checks for each configured browser; Firefox/WebKit were not rerun locally for this batch. The known CBH/CBV root-variation conversion failures remain unchanged.

### Expanded Undo/Redo

Undo and Redo now share a configurable snapshot count and estimated memory budget per workspace. The defaults are 500 edits and 32 MB; old or oversized snapshots are evicted. Immutable tree sizes are weakly cached without retaining discarded games. Whole-game analysis checkpoints use the same limits as ordinary editing. Settings are available in Edit moves and persist in this browser; game snapshots remain session-only.

Validation: 143 unit tests passed, with three optional native skips; the production build passed. Six focused browser cases passed for 125-edit Undo, ordinary variation editing, single/full engine-line insertion and real whole-game analysis. The 125-edit/preferences case also passed against production. Unit coverage exercises the shared Undo/Redo count/memory budget and replay exclusion.


### Resume where you left off

Refreshing or reopening Freebase now reopens the last saved game at its remembered mainline or variation position, with its chosen continuation. One browser-local bookmark references the current saved record; it does not store game contents, unsaved edits or Undo snapshots. Missing games/databases start fresh, changed lines stop at their nearest remaining position, and New game clears the bookmark. Manual navigation, searching, editing and saving during a delayed startup take priority over resuming. Existing draft recovery remains explicit. Re-selecting the active database also keeps its game results visible. Full multi-game Back/Forward history is deferred in favor of this initial scope.

Validation: **146 unit tests passed**, with three optional native compiler checks skipped; the production build passed. **Nine focused Chromium resume scenarios passed**, including refresh/new-tab reopening, variation continuation, missing records/databases, changed saved revisions, independent draft recovery and four delayed-startup interactions. **Eight public workflows passed against production**; CI includes these for each configured browser. The broader 188-case Chromium run passed 185 tests plus the two known CBH/CBV expected failures; its sole unexpected failure was an existing print-cancellation assertion racing a tiny request's completion. That assertion now queues cancellation immediately, and both row/native checks passed alongside the final resume scenarios. Firefox/WebKit were not rerun locally for this batch.

## CBH/CBV fidelity repair — October 13, 2026

The converter now carries alternatives at the starting position into its first move's PGN rendering. The previously lost `1.d4` branch and its final comment survive both CBH and CBV import, position search, notation replay and reload. All seven ChessBase 13 fixtures' complete move trees, positions, comments and NAGs match the source PGNs. Both row and native database backends retain the variation and find its positions. The two expected-failure markers have been removed.

Annotator and other extra native metadata remain unsupported. Every successful ChessBase import now offers a downloadable report and a notice explaining this limitation; a zero-error record count does not imply complete metadata fidelity. The originals remain unchanged. PGN continues to preserve the tested extra headers.

Validation: rebuilt the converter with **Emscripten 4.0.23**, including matching vendored source and JS/WASM assets. **146 unit tests passed**, with three optional native compiler checks skipped; the production build passed. **All 194 Chromium browser tests passed in 5.2 minutes**, with no expected failures. The **11 audit cases** passed, and **four production import workflows** passed against the built static app. CI now includes the audit's public UI cases in production checks for all configured browsers. Firefox/WebKit were not rerun locally for this repair. Fixture fidelity does not establish complete support for every ChessBase record type or release.

## Recoverable game deletion — October 13, 2026

**Database actions → Move selected games to Trash…** now retains explicit recovery records. **More → Trash…** lists them across reloads and supports restoration or confirmed permanent deletion. Normal search, opening trees, statistics and database exports exclude them. Row restoration rebuilds indexes; native restoration reactivates only explicitly trashed records, preserving IDs and advancing revisions. Permanent deletion rewrites native batches to remove the trashed PGN while leaving other records intact, including batches with rejected source records. Whole-database deletion also deletes its Trash. An empty row database with recoverable games keeps its storage backend.

Writes publish game/index/count changes and recovery records atomically. Selected-game deletion verifies the revision captured when selected; restoration advances revisions so old saved-game snapshots cannot overwrite recovered records. Trash entries have unique IDs, so a consumed recovery record cannot restore a later deletion. Cancellation preserves completed batches. Reference maintenance requires explicit authorization for that database; unfinished TWIC imports remain protected.

Validation: **146 unit tests passed**, with three optional native compiler checks skipped, and the production build passed. **Nine Trash browser scenarios passed** for both backends, public UI replay, reload, restoration, index/statistics/export exclusion, stale actions, cancellation, reference protection and simulated storage failure. The **28 existing affected storage/resume/reference scenarios passed**, and the public Trash workflow passed against production. Whole-database deletion checks additionally verify removal of Trash records. Firefox/WebKit were not rerun locally for this batch.

## Reviewed duplicate merging — October 13, 2026

**More → Review duplicates…** scans all saved games or the current filter, then previews a merge before saving. Metadata narrows candidates; full legal mainlines, starting positions, known players and full dates establish identity. Games with unknown metadata qualify only when their complete canonical PGNs match. Initials and opening prefixes do not establish duplication. Reviews retain comments, symbols, compatible variations and extra headers, with a base-game choice and explicit conflicting-header selection. Annotation conflicts show both retained versions.

Merging atomically publishes one replacement and moves every reviewed original to persistent Trash. Undo restores the original IDs and indexes and removes an unchanged replacement; restoring alongside an edited replacement preserves newer work. Revision checks, reference protection, cancellation and simulated storage failure cover both row and native backends. Reviews are limited to 50 copies and scans display up to 100 groups; additional copies remain saved for a later rescan. Broader matching and player aliases remain deferred.

Validation: **149 unit tests passed**, with three optional native compiler checks skipped; the production build passed. **25 affected Chromium browser tests passed**, including nine duplicate cases plus existing Trash and reference-protection checks. The duplicate review, header choice, merge, replay, reload and Undo workflow also passed against the production build. Firefox/WebKit and the full browser suite were not rerun locally for this commit.

## Player/opening preparation and cross-platform repair — October 13, 2026

**Players → Prepare…** opens the new **Preparation** panel. Reports separate a player's White and Black opening repertoires, compare opening frequency and completed-game score before/after a chosen year, and optionally compare with all players in a reference database. Date/Elo limits, explicitly reviewed aliases and an indexed position restriction apply to both reports. Count links preserve those exact filters and show games newest first; a dated example is replayable, and the filtered database tree provides concrete replies. Reports stay available while replaying and are marked stale after database/form changes. Saved searches retain the new filters.

Both storage backends aggregate game headers in a cancellable worker; bulk databases use compressed catalogs and postings without parsing every PGN. Tests cover report/count agreement, color and alias matching, unknown/partial dates, unfinished games, rating limits, transpositions, missing ECO columns, deletion, retained reports and saved-search reload. Valid ECO tags are retained; the subsequent opening-recognition fix below fills missing/invalid classifications in reports without changing headers. Reports do not detect novelty, infer name identities or generate engine advice. Each stored record counts once, including separately stored duplicates.

An isolated persistent Chromium profile imported the local `merged_2500.pgn`: **803,960 accepted records**, with **6,545 rejected records reported by the importer**. The cold opening-history report took **1.44 s** (warm **0.86 s**); the exact `Shulman, Yuri` report took **0.53 s** over 183 records. A 100-game opening/color group linked to exactly 100 games. That initial header-only report left this player's missing-ECO games unclassified; the opening-recognition fix below addresses this limitation. These older timing figures measure the header-only implementation. These are development-Mac observations, not device-independent guarantees. Source files and personal browser databases were unchanged. Desktop and 390-pixel layouts were visually inspected.

CI exposed and drove fixes for:

- Different native/WASM index bytes when C++ standard libraries ordered equal position keys differently. A total comparison across the complete entry now makes both compiler outputs deterministic; index layout is unchanged.
- Startup initialization resetting moves played before the first database was ready. Provisional board state survives database initialization, while import/edit actions wait for a destination. Intentional edits still cancel delayed saved-game resumption.
- Replay acting on the old board while a selected game was loading. Replay buttons now wait for the loaded game and respect line boundaries.
- An older asynchronous draft write announcing that a newer edit was saved. Recovery status now belongs to the current tree; regression coverage verifies persisted annotation text before reload.
- Import/Trash cancellation assertions racing very fast completed batches. Tests now hold a real committed batch until cancellation, retaining checks for partial progress, restoration and replay during import. Cold two-tab download checks allow time for lock handoff and WASM initialization.
- Firefox rejecting a development worker after reload with an empty-MIME, bodyless HTTP 304 (`NS_ERROR_CORRUPTED_CONTENT` in the trace). The local Vite server sends complete worker responses when revalidated; production's hashed assets are unchanged. A regression verifies the response's status, MIME type and full content.

Validation: **154 unit tests passed**, with three optional native checks skipped in the ordinary run; GCC native/WASM comparisons passed separately (**22 chess_db/bulk and 27 Scoutfish checks**). The full local Chromium suite passed **219 tests** before the final worker-response test was added. Fresh Windows and macOS CI each passed unit/build checks, **18 browser workflows** and the built-app preparation workflow. The first implementation CI run exposed the final Trash timing and Firefox worker-cache failures; all **19 affected resume/Trash checks** subsequently passed locally in each of Chromium, Firefox and WebKit, including the new HTTP response regression. The production build passed after these repairs.


### Preparation opening recognition

Preparation now recognizes games with missing or invalid ECO tags from the bundled CC0 named positions. The native backend reads the existing 128-bit main-line position index in bounded chunks, ignoring annotation branches; row databases use legal main-line replay. Both choose the most specific defining opening position, with deterministic ties and transposition support. Revision-bound caches avoid repeated work and are discarded when the source changes. Valid ECO tags and original PGN remain unchanged; custom-FEN games and unrecognized games remain explicit. No new import or index migration is required.

The default **Common openings** view combines related ECO groups, separately for White and Black; **ECO variations** supplies detail. Family/variation/period counts, saved searches and board exploration share classification filters. Reference family shares include all that family's codes in the reference, including variations absent from the selected player's games.

Verification used isolated browser storage and the local `merged_annotated.pgn` (336 MiB): **360,435 imported records**, **7,541 reported rejections**. The exact Shulman sample in that fresh import contained **445 games**, **444 recognized from moves**. The report completed in **0.96 s cold / 0.63 s warm** on the development Mac. The Black French group linked to exactly **74 games**; five other leading family counts also matched. A separate Shulman-only import checked every one of its 56 family links and 153 ECO/color links. Counts can differ from an earlier saved import; no personal browser database or source PGN was changed.

**158 unit checks** passed (three optional native checks skipped), and all **12 preparation/opening browser workflows** passed in each of Chromium, Firefox and WebKit. Coverage includes absent/invalid tags, transpositions, deeper annotation sidelines, custom-FEN games, White/Black and period counts, family aggregation, exact game/tree links, edits invalidating classifications and unchanged original headers. The production preparation workflow and production build also passed. Desktop and 390-pixel layouts were inspected.
