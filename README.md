# Freebase

Try the free hosted version of Freebase. Chess engines run on your device, and imported games stay in your browser. **[Open Freebase at chesswizard.org/free](https://chesswizard.org/free/)**

Freebase is a GPL-licensed browser chess database and analysis workbench. Open and edit games, search a local collection, explore opening statistics, build Polyglot books, and analyze positions with Stockfish 18 Lite, Stockfish 18, Berserk, Stormphrax, or Reckless. The engines use UCI in browser workers. The app runs on static hosting and stores your imported games in your browser.

This UCI edition starts from the standalone Freebase codebase before the human-model engines were added. It includes later fixes for streamed PGN annotations, repeated WASM database searches, and engine move previews. The source archive for the deployed ChessWizard build is available separately on the [ChessWizard source page](https://chesswizard.org/free/source/).

## Preview

![Annotated game and three Stockfish lines on the default Walnut & Ivory board](public/start/screenshots/analysis.png)

![Opening explorer showing move frequencies and results from a local database](public/start/screenshots/database-tree.png)

![Get databases with a file drop zone, TWIC and Lumbra downloads, and online account imports](public/start/screenshots/get-databases.png)

## Run Freebase

From the checkout, use Node.js **22.12 or newer on an LTS release**. The first installation needs internet access to download the pinned engines.

| Where | Command after `npm ci` |
| --- | --- |
| Your default web browser | `npm start` |
| A dedicated Electron window | `npm run desktop` |

The web app opens at **http://127.0.0.1:5290/freebase/**. The [getting-started page](http://127.0.0.1:5290/freebase/start/index.html) shows both launch options. On a hosted build, visit its `start/index.html` page and choose **Open web app**.

The desktop launcher installs Electron on first use and builds the app into `desktop/dist/`. The app opens the same workspace using a persistent desktop profile. Use PGN export and import to transfer games between desktop and browser profiles. On Windows, run the Electron command from Windows with native Node.js. A local web server can also run from WSL.

### Import databases

Open **Get databases** from the sidebar. Drop in a PGN, PGN.GZ, EPD, ChessBase CBV or CBH, or a ZIP containing supported files. For CBH, select the matching CBG, CBP and CBT files together. The same page downloads TWIC and Lumbra’s recent tournament games and groups online imports by provider. Both provider panels import games by username. Under **Chess.com**, choose **Import collection PGN** to save an exported PGN as a repertoire study with one chapter per game.

### Import Lichess studies

In **Repertoire** or **Get databases**, choose **Import Lichess studies**. Search a username and tick the studies you want, or paste several study links together. Each study is saved separately. A chapter link imports its entire study. Chapters, variations, and comments are stored on this device for offline use. For private studies, choose **Connect to Lichess** and approve Freebase’s request to read your studies. Freebase then continues your import. **My studies** shows your own studies, and **Shared with me** shows studies you contribute to. The connection lasts until you disconnect or reload the tab.

### Automatic TWIC database

On [chesswizard.org/free](https://chesswizard.org/free/), choose **Download latest issue on startup** in **Get databases** to import new weekly issues of [The Week in Chess](https://theweekinchess.com/twic). The first download imports the latest issue. Subsequent checks also pick up missed issues from the last 12 available. Each issue gets its own searchable database. The local launcher enables the latest weekly download by default.

**Get databases** shows download and import progress, **Pause TWIC**, **Retry TWIC**, and a **Download latest issue on startup** preference. Completed issues are reused without importing duplicates; interrupted imports retain completed batches and can resume. Each new weekly issue gets its own database. Deleting a TWIC database also disables automatic downloads, so it stays deleted until you explicitly request TWIC again. Imported games are available offline in the same browser profile and origin; choose a working database with **Save to** for your own analysis.

TWIC’s server does not expose its archives to cross-origin browser requests. The local launcher fetches and verifies the official ZIP in a private `.local-data/twic/` cache. The hosted site uses the small same-origin download service in `scripts/serve-twic.ts`, which caches issue metadata and relays the official ZIP on request for personal use. The browser unpacks and indexes the games locally. The archives are excluded from Git and the static build.

Set `FREEBASE_TWIC=0` in the launcher's environment to disable its download endpoint. Automated browser tests use this setting and isolated fixtures.

### Automatic Lumbra downloads

In **Get databases**, choose **Download latest OTB games** or enable **Download new OTB releases automatically**. Freebase downloads the newest annual over-the-board archive from [Lumbra’s published dataset](https://huggingface.co/datasets/Lumbra74/LumbrasGigabaseCCBYNC40), verifies its checksum, and unpacks and indexes the PGN on your device. New revisions add games to the year's reference database and skip exact duplicates. The full historical collection is available from [Lumbra’s downloads page](https://lumbrasgigabase.com/en/download-area-en/). The dataset is licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).

For a memorable local shortcut, run `npm run local` and open **http://freebase.localhost:8080** (or **http://localhost:8080**). This starts Freebase if needed and redirects to the existing `127.0.0.1:5290` origin, preserving access to databases already stored in that browser. Both listeners bind only to this computer. No hosts-file changes, administrator access or public DNS are needed; browsers resolve the `.localhost` name locally. The shortcut reuses an existing Freebase dev server and leaves it running when the shortcut stops.

On a Mac already using Apple's Apache on `127.0.0.1:80`, the optional `sudo sh scripts/macos/install-local-address.sh` adds **http://freebase.test**. It adds a hosts entry and a redirect in the existing server, backs up the changed files, validates the configuration, and reloads it. It does not install another service. Keep `npm run local` (or its login agent) running. This is a port-free **shortcut**: after opening it, the address bar shows the existing app URL so saved browser databases remain available. To remove it, remove the `freebase.test` hosts entry and `/etc/apache2/other/zz-freebase-local.conf`, then validate and gracefully reload Apache.

## Local studies

Choose **New study** to create a chapter collection. Open a game from a PGN or ChessBase database, select a move, and choose **Add to study…**. The chapter opens at the selected move. You can also create chapters on a blank board or set a FEN in the editor. Studies use the same move tree, notes, diagrams, and PGN export as saved games.

Choose **ChessDB.cn · online** from the **Opening book** source menu for evaluations of the displayed FEN. Choose **Save for offline use** in the header to store the browser app, import/search tools, and Stockfish Lite. The app caches other browser engine files as you use them online. MillionBase and imported books have their own local storage.

## Books, printouts and reusable searches

**Opening book → Create book from games…** builds a standard Polyglot `.bin` from a database, filtered results, selected games, or the displayed game including unsaved analysis. Choose the move limit, minimum frequency, and whether to include analysis branches. The build runs in a cancellable worker. Moves count once per game at each position; repeated positions do not inflate weights. Weights are scaled together when a position exceeds Polyglot's 16-bit range. Invalid games are reported and excluded. Generated/imported local books are kept in this browser; **Download book** exports a portable copy.

**Opening book → Book actions** edits a local Polyglot book at the displayed position or combines it with saved/imported books. Add legal moves, set weights (zero disables selection), or remove entries; **Save new book** preserves the originals. Combined weights are scaled together if needed and engine-learning fields reset. The default statistical book is read-only.

**More → Print game / Export diagram…** provides a preview, browser printing/Save as PDF, a self-contained readable HTML game, and SVG/PNG diagrams. Choose comments, variations and diagram orientation. **Database actions → Print selected games… / Print filtered games…** prepares up to 100 saved games in the current sort order, with contents links and separate printed pages. Set **First moves per game** for an opening overview; 0 prints the full games. Large annotated collections may require smaller selections. **Edit moves → Insert diagram** places an undoable board in the notation and printout. The marker is stored as `{[%diagram]}` in PGN comments; other readers may preserve it without rendering it.

**Filters** supports player pairs in either color, optional exact player names and, under **More header filters**, site, round, annotator, source, separate White/Black rating ranges and minimum/maximum mainline game length. Unknown ratings do not match a rating range. These criteria combine with position and date searches. **Filters → Saved searches** remembers named filters and sort order, including position/material constraints, for reuse in any database. **Players → Show** switches among paginated players, events, opening codes and a crosstable. Clicking a player starts an exact-name search in either color, replacing any previous player-pair constraint while retaining other filters. Event selection uses an exact event name; use date filters to distinguish editions. Crosstables describe the filtered records, not an inferred official tournament: missing games and tie-breaks are not invented. Click a result to replay its game.

The read-only benchmark `FREEBASE_BENCH_URL=http://127.0.0.1:5187/freebase/ node scripts/benchmark-book.mjs /path/to/games.pgn` requires a separate test dev server and isolated browser. Set `FREEBASE_CHROMIUM` if using an existing Chromium binary. It records book size, accepted/rejected counts, elapsed time and main-thread responsiveness without changing the source or a personal database.

## Create, save and copy games

- Click **New game**, play moves on the board, and use **Edit info** for players/result. Choose the working database in **Save to** beside **Save game**; the choice is remembered while browsing other databases and after a refresh. An existing **Work** database is preferred initially, with the current writable database or **My games** as a fallback. **Save to → New database…** creates a destination without changing the displayed game.
- **Save game** updates a game opened from the chosen destination. Saving into another database makes a separate copy and keeps the source editor open. **More → Save as new game** makes another copy in the same database.
- **Copy game** copies the displayed game, including unsaved edits, comments and variations, as standard PGN. **Paste PGN → Use copied game → Open as game** opens an editable copy; **Save game** stores it in the **Save to** database. You can also paste PGN text from another app into that dialog.
- To copy several saved games, select their checkboxes and click **Copy 5 games** (the count follows your selection) directly above the game list. Select the destination database in the sidebar and click **Paste 5 games**; the destination name appears beside the button. All copied games are saved together, including annotations and variations, and exact duplicates are skipped. The same actions remain available in **Database actions**.
- Copying within Freebase also works when the browser blocks system clipboard access. Games are saved in this browser; use **More → Export current game** for a downloadable PGN file.
- **More → Copy previous moves** copies only the route through the displayed position, including its comments. **Edit moves → Start game from this position** keeps the later continuations as a FEN-based study; Undo restores the full game.
- **Get databases → Lichess → Import games** asks for a username and game count (default **100**, adjustable from 1 to 10,000). It creates **Lichess · username** from the newest completed standard games, both colors and all standard time controls. The browser calls the [Lichess game export API](https://lichess.org/api#tag/Games/operation/apiGamesUser) directly; no login or Freebase server is involved. Download progress and **Stop** are available. Failed, empty or cancelled downloads do not create an empty database. After download, the existing PGN importer validates moves and builds the usual searchable indexes, retaining clocks and available annotations.
- **Get databases → Chess.com → Import games** uses the same flow and default **100** games, creating **Chess.com · username**. It reads the [public monthly archives](https://www.chess.com/news/view/published-data-api) one at a time, newest first, until it has enough completed standard games. Games are ordered by finish time; variants and duplicate game IDs are excluded, while the supplied PGN, clocks and annotations are retained. Both colors, rated/casual games and all standard time controls are included. No login is needed. Chess.com caches its public archives, so newly finished games may not appear immediately.

## Editing and analysis workspace

**Edit moves** beside the notation promotes/reorders variations, deletes a continuation, removes comments/symbols/sidelines, inserts a hypothetical pass, and merges PGN analysis. **Undo/Redo** retain up to 500 edits by default, within a shared estimated 32 MB history budget; replay does not consume history. **Edit moves → Undo history / Undo memory budget** chooses 100–2,000 edits and 8–64 MB. Large games can retain fewer edits. Preferences persist; edit history resets when opening another game or reloading. Whole-game analysis uses the same limits. Keyboard: Ctrl/Cmd-Z, Shift-Z (or Ctrl-Y), and Ctrl/Cmd-S to save. **Merge selected into this game** in Database actions combines up to 100 selected games without changing the source records until you explicitly save.

**Set position** has a piece palette, side-to-move, castling/en-passant rights and move number, plus FEN input. Right-drag board arrows and square highlights are saved with their positions using standard PGN directives. Long variations can be folded individually or together.

Below the notation, click **!**, **?**, **!!**, **??**, **!?** or **?!** to annotate the selected move; clicking its active symbol again clears it. **×** clears move quality. **Position assessment** separately sets or clears `=`, `∞`, `+=`, `=+`, `±`, `∓`, `+-` and `-+`. Existing comments and other NAGs remain intact. **Alt+1** through **Alt+6** select/toggle move symbols in the displayed order; these shortcuts leave text fields and dialogs alone. Annotation changes support Undo/Redo and persist after **Save game**, including variations and PGN export.

Hover a move in the notation, engine line, database tree or opening book to preview its board without navigating. Click to play it; Escape dismisses the preview. Previews follow the main board's orientation.

**Lock position** keeps engine analysis on one position while you replay elsewhere; **Compare engines** opens an independent second engine. Clicking a locked continuation inserts it at the position that was analyzed. **Analyze whole game…** also offers a move range, side, time/depth limit, mistake threshold and optional better continuations.

**Save line** beside an engine variation adds its complete continuation and a labeled root evaluation without moving the board. Existing notes and main lines remain intact; Undo removes the edit. Click **Save game** to store it in the database.

**Insert best move** adds only the first move of the engine's top continuation, keeping the displayed board and main line. With **Lock position**, it inserts at the analyzed position even while you replay elsewhere. Repeating the action reuses an existing move; Undo removes a new insertion. It is available once the engine has a candidate for its analyzed position.

Completed engine searches are remembered locally for up to 2,000 combinations of engine, settings and full position history. **Search again** refreshes a saved result. **Settings → Remember analysis / Clear saved analysis** controls this cache without changing game annotations.

**Settings → Advanced engine options → Load engine options** reads the selected engine's UCI parameters. Change values, then **Apply engine options**; **Reset engine options** restores defaults. Saved parameters apply to analysis and whole-game review. Unsupported browser capabilities are listed separately. Supplied W/D/L percentages use White's perspective and the engine's outcome model, not a predicted human result.

**More → Go to game number** jumps within the current filtered/sorted results. **More → Mouse wheel replays moves** enables replay by scrolling over the board, following your chosen variation. The **▷** button beneath the board replays the chosen variation automatically; **More → Replay interval** sets its speed. Manual navigation, editing, dialogs and leaving the tab pause replay. **Columns** in the notation switches the main line to White/Black columns while keeping comments and variations visible.

**Practice game** beside Edit info hides the saved continuation. Play on the board or type a move; choose White, Black or both sides, starting here or at the game root. It follows the variation you selected while replaying. Hint, Reveal / skip and Restart are available; the score measures recall, not rating. After a different move, **Check my move** compares the starting position, your attempt and the saved move with a bundled engine, revealing each White-perspective evaluation as it finishes. Practice never modifies the source game. Escape closes the window and returns keyboard focus to its opener.

**Open database** also accepts `.epd` position collections. Imported identifiers become event names for searching; legal solution lines and best moves become replayable branches. Supplied evaluations are labeled and shown from White's perspective. Invalid lines appear in the import report. Original opcodes remain in an `EPD` PGN header; unsupported operations are not executed. **More → Export position as EPD** exports the displayed board and its main continuation. This is position interchange, not automated engine-test scoring. PGN and EPD files can accompany one ChessBase archive or one CBH/sidecar set in the file picker.

**Database actions → Edit game headers…** changes one metadata field across selected games, filtered results, or the entire database. Review the scope and value before updating. Moves and annotations stay intact; search indexes are updated with each completed batch. Stop keeps completed batches. Export a PGN copy first if you need a reversible backup. Unsaved analysis remains in the editor and cannot silently replace a newer saved record.

**Database tree → Reference filters** limits statistics by average rating, date, or your game-list filters. **Show games with this position** uses the same constraints. Next/previous game buttons follow the current filtered sort order, including page boundaries.

**Resume where you left off:** refreshing or reopening this app in the same browser reopens the last saved game at its remembered move, including a selected variation and continuation. Only one bookmark is retained. A deleted game/database starts with a fresh board; a changed line opens at its nearest remaining position. **New game** clears the bookmark. Unsaved edits continue to use the separate **Restore** / **Discard** recovery prompt. **Recent games** remains a session list of up to 20 games per database.

In **Database tree**, turn on **Player ratings and dates** to see the average rating of the player making each move and its latest game year. Unknown ratings are omitted; hover an average to see its sample size. These columns follow the reference filters.

Opening names follow the selected branch, including transpositions, from 3,865 named positions in Lichess's CC0 dataset. At the initial board, the main line's opening is shown. **Use in game info** updates ECO/Opening explicitly; existing imported headers are preserved otherwise. Data, provenance and an offline rebuild script (`npm run openings:build`) are included.

### Scoutfish pattern search

Choose **Games → Find pattern…**. Enter required pieces such as `Nd5 pf6`, select pieces from the displayed board, or use its pawns/material. Uppercase pieces are White and lowercase pieces are Black. Other squares are unrestricted unless listed under **Empty squares**. `N[c-e4-6]` means a White knight anywhere in that area; `KRPKR` means king, rook and pawn against king and rook, with no other pieces.

**Sequence / advanced** provides examples and the Scoutfish JSON query editor:

```json
{"sequence":[{"white-move":"f4"},{"black-move":"d5"},{"pattern":["Pe5"]}]}
```

This finds f4, then ...d5, then a White pawn on e5, allowing intervening moves. Use `streak` for consecutive half-moves. `{"attack":[["N??","q??"]]}` finds a White knight attacking a Black queen. These are geometric attacks, including pinned pieces, not engine judgments about whether a capture wins. Move rules distinguish captures, promotion pieces and castling sides, but ignore check/mate suffixes.

Header filters apply first. Sort, export and save the resulting search normally; clicking a game opens the final matching step. Progress and cancellation remain available. The actual Scoutfish C++ parser and evaluator run in a local WASM worker. New bulk imports build a compact mainline index alongside the existing position index; older databases prepare and retain it on first use. Edits invalidate the affected index. Queries cover **main lines**, including FEN starts, not annotated sidelines. Full CQL syntax, position similarity and automatic sacrifice classification are not implemented.

## What works

- Local PGN import with background legal replay, progress, cancellation, duplicate detection and a report of rejected games. Large first imports (over 5 MB) use the C++/WASM bulk parser directly. Invalid games are not silently truncated. Comments, NAGs, FEN starts and nested variations are retained.
- Persistent databases in IndexedDB; multiple database workspaces; explicit save/append; revision checks against stale writes from another browser tab.
- The main search box uses player/event substring indexes, matching either color. ECO/result/date indexes are also available. Searches show a pending state and superseded searches are cancelled. Position search and opening statistics use a C++/WebAssembly adapter built on `chess_db`, including variations, FEN starts and final positions. Scoutfish C++/WASM provides mainline piece masks, material, attacks and move sequences through **Find pattern…**. Position identity retains side, castling and legal en-passant rights, but excludes clocks.
- Search/filter/paginate games, select games, copy between databases, paste PGN, export current/selected/filtered/all games, rename a database and remove selected games. Click any game-list column to sort all matching games across pages; **Date** starts newest first, a second click reverses it. Missing values stay last. The trash button beside a database deletes its browser copy and indexes after confirmation; original PGN/ChessBase files are untouched.
- Chessground board with a remembered 2D / 3D Staunton style switch beside **Flip board**, promotions and underpromotions, arrow replay, default branch plus variation picker, clickable notation, comments, NAGs, promoting a variation and FEN setup. Both styles share the same playable board and position; 3D uses rendered pieces rather than a rotating camera.
- Moves use piece figurines in notation, variations, engine lines and book/database moves. Saved and exported PGN retains standard SAN piece letters.
- Choose **Stockfish 18 Lite** (7 MB), **Stockfish 18** (108 MB), **Berserk 14** (25 MB), **Stormphrax 8** (57 MB) or **Reckless 0.10 dev** (64 MB) from the selector in the **Engine** panel. The choice is remembered. Engines and networks download from this site's static assets only when used; all search runs locally in single-thread WebAssembly workers. All five support live MultiPV, White-perspective scores, clickable continuations, depth controls, whole-game analysis and practice. Stockfish provides adjustable skill; the other engines practice at full strength. Reckless's browser API uses a fixed 16 MB hash table; the other engines support adjustable hash. Sizes are approximate uncompressed runtime assets; HTTP compression can reduce transfer size.
- **Engine → Practice options…** starts a separate practice game from the board. Choose White/Black, an engine and strength, and either untimed play or minutes plus increment. Pause/resume, resign, then **Save practice copy** or download PGN with clock times. Engine loading does not consume time. Save before closing; the source game stays unchanged. Quick **Play from here** remains available. These are unrated practice games, with repetition/fifty-move claims accepted automatically.
- Whole-game, selection and filtered-game analysis, incremental saves, cancellation, suggested alternatives at mistakes, and a clickable evaluation graph.
- Hover over a move in an engine line to preview its resulting position on a small board, oriented like the main board. Keyboard focus also shows the preview; Escape dismisses it. Clicking still adds the continuation to the game.
- Database move trees, a separate reference database, player statistics, a prebuilt MillionBase opening book selected by default, and optional local Polyglot books. MillionBase shows move frequencies and White/draw/Black results; Polyglot weights are not win probabilities.
- Automatic position indexing on import and save. **Database actions → Rebuild position index** upgrades older browser databases or rebuilds existing indexes, with progress and cancellation. Completed batches remain saved after cancellation; older games remain searchable during the upgrade.
- Experimental CBH/CBV import via bundled WebAssembly converters. Choose CBH + matching CBG/CBP/CBT and optional CBA together, or one unencrypted CBV. Imported games become a local working database; originals are not modified. First-move alternatives are preserved in the ChessBase 13 regression fixtures. Annotator and other extra native metadata remain unsupported; successful conversions also offer an import report explaining these omissions. Use PGN interchange when those fields matter.

## Protecting reference databases

Large collections are reference databases: imported files over 5 MiB, or any collection with at least 10,000 games (including databases imported by older versions). They are marked **reference** in the sidebar and excluded from **Save to**. New games, pasted games, practice games and engine-analysis copies go to the chosen working database. If no writable database remains, saving creates **Work**. File and online imports open their own databases; **Try sample games** always opens a separate **Sample games** database.

To deliberately change one saved reference game, open it, edit it, then choose **More → Replace game in reference database**. Normal saves make a separate copy. Bulk header edits and game deletion are disabled for reference collections. You can still search, copy, export, rebuild indexes or explicitly delete the whole browser database. Your original files are never modified.

## Default MillionBase opening book

MillionBase downloads automatically in the background shortly after the workspace appears. Open **Opening book** to see download progress and browse it when ready. No database import or indexing is required. Click a book move to play it and see the next replies. Results and **White score** always use White's perspective, including when Black is to move. A local `.bin` book can be opened alongside it; the source selector switches between them.

The bundled book has **1,461,929 positions**, **2,113,453 moves** and **3,140,069 game observations at the starting position**. It uses the MIT-licensed [OOBS sample derived from MillionBase 3.45](https://github.com/nguyenpham/oobs/tree/c22b70ac914c2d4bfce387b03761b2c656e20152), credited to Nguyen Pham and MillionBase collector Ed Schröder. The upstream selection covers the first **15 moves**, games of at least 40 plies, a 2000+ Elo filter, and moves with at least three observations. It is an opening reference, not a download of full games. Frequencies refer to retained book moves; historical results are not predictions or engine evaluations.

The **30.6 MB** prebuilt book is **one compressed file**, accompanied by a small manifest. One asynchronous request fetches the whole book, including when another tab is selected. Board navigation and local books stay usable during download. Navigating positions shares the same request; it never starts another download. All assets come from the same static site, with no runtime database service, range requests or third-party calls.

SHA-256 verification precedes use and caching. The complete book is automatically saved locally (CacheStorage, with an IndexedDB fallback where needed), so future visits read it without downloading it again. Corrupt cached copies are replaced. The previous multi-file book cache is removed only after its replacement is saved. **Stop download** cancels; **Retry download** starts again from the beginning. Failed or partial downloads are never presented as a ready book. With blocked/full storage, the book still works for the current visit and explains that it could not be saved.

Once saved, new position lookups work without a connection while the app is open. This caches the book data, not an installable offline copy of the application. Clearing site storage removes it; browsers can also evict cached data. The compressed file has internal blocks with offsets in the manifest: only the required block is decoded for a lookup, with at most eight decoded blocks retained in memory. These are local slices of the one file, not separate network downloads. No personal game collection is shipped.

The ready-to-serve assets and their license are in `public/books/millionbase-345-c22b70-v2/` and are copied into `dist/` by the normal build. Deploy that directory along with the app. Serve `millionbase.book` as an ordinary binary file without adding `Content-Encoding: gzip`: its stored content is already compressed and the client decompresses it. Versioned book files can use long-lived immutable cache headers. The previous 256 individual `.book` files have been removed from the build.

Maintainers can rebuild independently of ChessFighter, using Python 3 and `python-chess==1.999`:

```sh
python3 -m pip install python-chess==1.999
npm run books:build
# Or use an already downloaded, checksum-verified source archive:
npm run books:build -- --archive /path/to/book-mb3.54.obs.db3.zip
```

The builder pins the upstream commit and archive checksum, verifies every source move, merges equivalent FENs with legal en-passant normalization, and converts side-to-move results into White/draw/Black counts. `manifest.json` records provenance, counts, the complete file checksum and internal block offsets; `validation.json` records rejected rows (zero in this build). The upstream archive filename says `3.54`; its README identifies the dataset as MillionBase **3.45**. Users and normal deployments do not need Python or the source database.

## Browser boundaries and current gaps

- A website cannot directly launch ordinary desktop UCI executables. This app includes compatible WebAssembly builds of Stockfish, Berserk, Stormphrax and Reckless. Berserk, Stormphrax and Reckless require WebAssembly SIMD, available in current mainstream browsers; no cross-origin isolation or SharedArrayBuffer is needed. Their synchronous searches are stopped by terminating the worker, so **Stop**, changing engines and navigating positions cancel immediately.
- Native HCE databases, encrypted CBZ, ChessBase CBH editing/export, newer ChessBase formats, CTG books and Chess960 are not supported in this first release. Use PGN or Polyglot where appropriate. CBH/CBV conversions are experimental, with a 256 MB total-input limit. PGN imports stream without that limit, subject to device resources and browser storage quota.
- PGN threat variations containing a null move (`--`) retain their diagrams and continuations. The pass is not counted as a played move in the database tree; engine analysis starts from the diagram after the last pass.
- Imports accept UTF-8 and legacy Windows-1252 text, including mixed reference files. Nested comment braces and unescaped quotes in header values are accepted; saving an edited game produces normalized PGN. Destination-only en-passant and origin-qualified notation from older exporters are accepted only when exactly one legal move matches; ambiguous moves are rejected. The 8 MiB bound applies to an individual game record, **not the database file**. Bulk imports recover at complete subsequent game headers after malformed annotations, reporting rejected records and continuing with later games. Where no reliable boundary is found, import stops with the byte offset and retains completed batches.
- The CBH decoder can skip unsupported records; the import report distinguishes those from PGN legal-replay failures. File-picker format support is not a claim of perfect fidelity across every ChessBase release. Compression paths need a larger fixture corpus before broad compatibility claims.
- Database trees count mainline continuations per game; position search also finds variations. Material and pawn scans are slower than indexed header/position queries. First import builds a persistent index; reopening a saved database does not replay its games.
- Analysis progress is checkpointed, but closing the page stops computation. Jobs do not yet resume automatically after reopening. Keep the page open while analyzing; replay and database browsing remain available.
- Unsaved edits receive a local recovery copy after a 400 ms debounce. After reload, choose **Restore** or **Discard**. A newer saved version is never overwritten by restoring an older draft; that draft opens as a new game. Recovery is not a backup of browser storage; exported PGN remains portable. The last saved game and replay cursor resume automatically; other open editors and Undo snapshots are session-only.
- More desktop features remain: preparation history/novelty and engine-assisted plans, broader duplicate matching, player-identity cleanup and spaced-repetition training. Player repertoires and historical opening reports are available in **Preparation**. See the [historical feature comparison](docs/FEATURE_PARITY.md) for the broader inventory.
- No cloud sync or server backup. Browser storage may be cleared. Export PGN backups, especially before changing devices or site origins. Opening a file creates a browser copy, not a writable link to the original file.

## Static hosting

```sh
FREEBASE_BASE=/free/ npm run build
FREEBASE_BASE=/free/ npm run preview
```

The preview is available at **http://127.0.0.1:4290/free/**.

Serve the contents of `dist/` under `/free/`, with `index.html` as its directory index. Redirect `/free` to `/free/`. Serve `.wasm` as `application/wasm` and `.mjs` as JavaScript. No API, Python service, Node server, database server, cross-origin isolation or COOP/COEP headers are needed. HTTPS is recommended; localhost also supports the APIs used during development.

For another path, build with `FREEBASE_BASE=/chosen-path/ npm run build`. All workers, converter modules and engine assets use the configured base path.

Engine downloads occur only on use. The full engine asset is large; the normal UI bundle and Lite engine do not require downloading it. Cache versioned JS/WASM assets with suitable cache headers; avoid long-lived caching of `index.html`.

Reckless's verified binary and corresponding source are bundled in `vendor/reckless/` and installed automatically by `npm ci` / `npm run engines:fetch`. The source archive is available through **Engine → Settings → Engine source**. Only maintainers rebuilding Reckless need Rust: see [the pinned build instructions](vendor/reckless/README.md). This uses upstream's WASM API at commit `a6fa482c`, identified as a development build in the selector.

## Tests

```sh
npm test
npx playwright install chromium
npm run test:browser
```

`FREEBASE_CHROMIUM=/path/to/chromium` selects an existing isolated headless executable. Tests cover PGN/variation fidelity, legal move rejection, promotion, transpositions, the Polyglot key, UCI score orientation/history, browser persistence, copy/export, live WASM analysis, batch saves, stale-tab protection, CBH/CBV conversion and mobile layout. The actual chess_db WASM binary is tested against independently replayed positions, including pinned en-passant, castling, underpromotions, repeated positions, variations and terminal positions. Browser tests cover index updates/deletes and migration of older databases. They do not interact with desktop applications or personal browser profiles.

`npm run test:chessdb-native` additionally requires a C++17 compiler (`CXX` or `c++`). It builds the vendored source natively and compares both the legacy and bulk indexes and query results with WASM. This optional comparison is skipped by `npm test` unless `FREEBASE_NATIVE_CHESSDB` names a native build.

Bulk-import browser tests compare sequential and parallel imports byte for byte, including source order, annotations, variations, rejected games, duplicate checks across batches, compressed header catalogs and opening statistics. They also exercise cancellation in both modes, malformed-annotation recovery in databases larger than 8 MiB, preserving earlier batches after a prefetch error, legacy-notation duplicate checks/replay, and recovery after a worker fails to load.

With the dev server running, `FREEBASE_BENCH_GAMES=2000 node scripts/benchmark-chessdb.mjs` measures the complete browser import, header search, position search, opening tree and rebuild path using synthetic games. Set `FREEBASE_CHROMIUM` as above if needed. It uses a fresh headless browser profile; no personal databases are touched. These synthetic measurements do not establish million-game or varied-corpus performance.

For opt-in tests against your own reference files, run `node scripts/test-reference-databases.mjs /path/to/database.cbh /path/to/database.cbv /path/to/database.pgn`. For CBH, the script also selects matching CBG/CBP/CBT and optional CBA companions from the same directory. This imports the complete files in a separate persistent headless browser profile, checks player and exact-position searches, opening statistics, first/middle/last games, reload persistence and UI replay. Source files are read-only. Reports, screenshots and the test profile go under `test-results/reference-*`; set `FREEBASE_REFERENCE_OUTPUT` to keep them elsewhere. With that same output path, `FREEBASE_REFERENCE_RESUME=1` repeats checks on completed imports without importing them again. For a single-file run, `FREEBASE_EXPECT_GAMES` checks the imported + duplicate + rejected count against an independently counted source total. Real-file tests are not part of CI and do not bundle or upload anyone's databases. `node scripts/benchmark-bulk-native.mjs /path/to/file.pgn native` measures **Freebase's custom bulk parser**, compiled natively; use `wasm` to measure it under Node. These parser measurements exclude browser storage and duplicate comparison, so compare them separately from full imports. Both modes report stage timings and SHA-256 digests of all index/metadata output. `FREEBASE_BENCH_WASM=/path/to/older/chessdb.mjs` compares an older WASM build.

To benchmark the **original installed tools**, use `node scripts/benchmark-reference-tools.mjs /path/to/file.pgn /path/to/chess_db/parser /path/to/scoutfish`. It copies the source into an owned temporary directory, builds fresh indexes sequentially, reports actual wall time, and removes the temporary files. The source and existing sidecars remain untouched. Native tools may repair/skip records differently; this is an architectural comparison, not a correctness oracle. Native chess_db's reported “Processing time” excludes sorting/output, so the script also records complete wall time.

To verify the built static app through its actual file picker, run `npm run build`, start `npm run preview`, then run `node scripts/test-production-import.mjs /path/to/varied-reference.pgn`. This checks first-row and full-import latency, replay, changed position/player search results and reload persistence without development-module imports. It uses an isolated profile and never writes to the source file. `FREEBASE_EXPECT_IMPORTED` optionally checks the accepted game count; `FREEBASE_EXPECT_RECORDS` checks accepted + duplicate + rejected counts. `FREEBASE_CHROMIUM`, `FREEBASE_REFERENCE_OUTPUT` and `FREEBASE_BENCH_URL` select the browser, report folder and URL.

## Reference-file performance

Measured on the development Mac (16 logical cores, 128 GiB RAM) in isolated headless Chromium profiles (2026-10-11). Files stayed local. The earliest two PGN runs overlapped; each latest merged-file import ran without another full import benchmark. Times are observations on this device, not guarantees.

| Input | Source records | Previous import (`bulk-2`) | Latest import (`bulk-4`) | Saved page after reload |
| --- | ---: | ---: | ---: | ---: |
| Mega2500.cbh + companions | 354,738 | Not measured | **31.41 s**, including 26.78 s conversion | **34 ms** |
| Mega2500.cbv | 354,738 | 2m 04s, including 32s conversion | **34.40 s**, including 29.51 s unpacking/conversion | **34 ms** |
| merged_2500.pgn | 810,505 | 4m 05s, overlapping another import | **9.36 s** | **56 ms** |
| millionbase.pgn | 2,197,188 | 7m 42s, overlapping another import | Not remeasured | 99 ms |

The intermediate `bulk-3` browser import took 70.26 seconds. The current full import takes **9.36 seconds**, including legal replay, position/header indexes, duplicate checks and browser storage. A separate test using the **production UI and real file picker** took **9.57 seconds**, with the first games visible after **0.80 seconds**. Both accepted 803,959 games, reported the same 6,546 invalid/unsupported records, passed search/replay/reload checks, and made no external requests. The production position query returned 60,222 games after replaying a move; player filtering also passed.

`bulk-5` adds recovery for malformed annotated collections. The 352,770,126-byte `merged_annotated.pgn` previously stopped on a 7 KB game with an unmatched comment brace; initial parallel prefetch also discarded earlier unsaved batches. It now imports in **29.68 seconds**, accounting for all **367,976 source records**: 358,246 accepted, 2,189 exact duplicates, and 7,541 rejected records. All 22 search/replay checks plus reload and UI replay passed. A separate production UI file-picker test completed in **30.32 seconds**, showed the first games after **0.81 seconds**, and verified the same counts, position/player searches, replay and persistence with no external requests. A separate record-boundary audit caught and fixed another malformed annotation that had combined 1,818 games into one rejected record. These fixes preserve original source bytes; no source file was repaired in place.

The same full parser/index job run sequentially under Node/WASM went from **135 seconds (`bulk-2`) to 58 seconds (`bulk-3`) to 48.84 seconds (`bulk-4`)**. All 70,418,813 binary entries and all game metadata, including rejection reports, have identical SHA-256 digests. The larger browser improvement comes from parallelizing bounded batches, including header catalog construction, across 10 workers on this machine.

A fresh run of the original installed `chess_db` tool took **13.4–15.4 seconds** including sorting/output; Scoutfish took **6.8–7.8 seconds** in two fresh runs. These exclude header indexing and browser persistence. They use different record/repair policies (806,710 and 806,023 accepted games respectively), so they are not interchangeable correctness baselines. Freebase calls the actual chess_db C++ SAN decoder for common moves, with repair disabled and additional strict legality checks. Its variation-aware bulk import loop and 24-byte-per-position index remain custom. The later Scoutfish integration adds a separate compact mainline move stream for pattern queries; exact position lookup still uses the existing binary position index. Browser import uses multiple cores, so it is not a single-core WASM-versus-native comparison.

On October 13, `bulk-8` imported the same 724 MB reference, including its new Scoutfish index, in **13.64 seconds**: 803,960 accepted and 6,545 rejected records. A first White-knight-on-d5 search across that database took **7.20 seconds** (183,801 matches); a different knight pattern and a three-step sequence took **6.91 seconds each**. Combining the knight pattern with Shulman took **0.82 seconds** (27 matches). Reopening the database worker reused the stored index and took **6.93 seconds** for the knight query. This was an isolated persistent Chromium profile on the same development Mac; a 20 ms UI timer remained active throughout. Scoutfish scans compact moves for arbitrary patterns, rather than using a precomputed posting list for every possible query. Older databases have additional first-use indexing cost. These observations do not replace the dated import measurements above or guarantee laptop performance.

The earlier speed gap came from per-byte index output, repeated token/string work and serial batch processing, rather than IndexedDB alone. The latest changes reuse the C++ decoder directly, copy JSON/string runs in blocks, and parallelize parsing and header catalogs. In the 9.36-second browser run, IndexedDB writes took 1.77 seconds. Reported `nativeStages` durations sum work across workers and can exceed elapsed wall time; `nativeMs` measures parent-worker preparation/wait time. These timings must not be added as independent serial phases. Saved `native-v1` databases remain compatible.

The earlier CBV importer took 88 minutes for the same acceptance results; storage dropped from 7.12 GB to 1.33 GB. Current CBH and CBV runs each imported 354,171, skipped 6 identical duplicates and reported 561 unsupported/invalid games, with 22 search/replay checks plus reload and UI replay passing for each. CBH conversion took 26.78 seconds, followed by 4.63 seconds for import/indexing/storage; CBV unpacking and conversion took 29.51 seconds, followed by 4.89 seconds for import/indexing/storage. Format conversion is now the dominant cost. These runs were sequential with no external requests. The merged PGN imported 803,959 and reported 6,546 records it could not legally replay. Millionbase imported all 2,197,188 with no rejections. The reports account for every source record; rejected games are not silently truncated.

Across the reference tests, opening-tree queries took 4–5 ms, player queries about 0.2–1.4 seconds, and sampled cold position queries about 0.03–0.81 seconds. Cached result pages were faster. Reload timings measure the saved-database request in a new worker after page reload, excluding browser startup and the website download. The millionbase figure above has not been remeasured with the parallel importer. Larger annotated games, fewer cores and slower devices will differ.

## Rebuild converters

Generated `.mjs` and `.wasm` modules are included under `public/converters/`, alongside source in `vendor/`. Install and activate **Emscripten 4.0.23**, then:

```sh
npm run build:converters
# Or EMXX=/path/to/em++ npm run build:converters
```

The CBH source derives from the project's C++ translation of Dominik Klein's MIT-licensed cbh2pgn decoder. Local changes retain arbitrary starting FENs and root variations and report unsupported/error counts. The uncbv source is vendored from `antoyo/uncbv-cpp` commit `9569404a5b0d0d109d994243216ff425c2e34f13`, GPLv3 or later. Local changes disable encrypted CBZ, constrain archive output paths and add basic size checks. See `THIRD_PARTY.md`.

Large private/incognito sessions can hit a separate browser memory limit even when disk storage is available. Use a regular browser profile for large reference databases. Import failures report committed progress; already saved batches remain searchable and source files are unchanged.

## Architecture

`model.ts` owns legal replay, serialization and position identity. `database.worker.ts` owns IndexedDB transactions, streaming imports and queries. `chessdb.ts` adapts the vendored C++ parser in that background worker. `engine.ts` owns the UCI/WebAssembly engine session. `analysis.ts` produces checkpointed annotations. `converters.worker.ts` isolates native format conversion in a disposable worker. `polyglot.ts` searches book entries with binary search over local file slices. React coordinates these adapters and the board without server calls.

Database writes are serialized inside each worker and transactionally checked in IndexedDB across browser tabs. Updating a game replaces its index entries in the same transaction. Appends never overwrite an existing header match. Exact duplicate import checks include headers, moves, annotations and variations.

### chess_db browser adapter

New reference databases use `bulk-database.ts` and `bulk-index.ts`. For first imports over 5 MB, Freebase's custom C++ parser (`bulk.cpp`, using chess_db's Stockfish primitives) reads bounded 4 MB byte windows (up to 8 MB for a single record), checks legal moves in every variation, and writes a sorted binary position index. This is not the original chess_db import loop compiled unchanged. Import does not construct JavaScript game trees or browser records for every position. The original PGN byte slices remain the source for replay, editing and export.

Common SAN tokens use chess_db's original `Position::san_to_move` C++ implementation, with a strict mode that disables native repair/guessing and checks pseudo-legality, check evasion and king safety. Other notation retains the validated target-directed decoder; castling, promotion and en passant retain the complete legal generator. Ambiguous or illegal notation is rejected. Input/index output and JSON strings use block operations; boundary scanning avoids allocating discarded token strings. These optimizations preserve the binary format, fingerprints and metadata.

For files of at least 32 MiB, `bulk-import-pool.ts` schedules complete records across up to 10 WASM workers, leaving two reported CPU cores available. Smaller files use one worker. The native lexer finds batch boundaries, including nested comments and variations; batches never split a game. Child workers also prepare compressed header catalogs and opening statistics. Only a bounded number of batches are in flight, and the writer commits them in source order, performing duplicate and revision checks centrally. Cancellation and errors terminate pending workers; a failed worker reports an error without killing the database worker. This uses ordinary Web Workers, not shared memory or a server. Import reports include worker count and separate scan, replay, sort, index-write and metadata timings for profiling.

Malformed-record recovery requires complete line-oriented Event/White/Black/Result headers, rather than a stray tag mentioned in prose. Incomplete comments are allowed to continue into the next input window before recovery is attempted. Valid comments quoting PGNs are retained. Failed records are also checked for swallowed game headers, including cases where an extra closing brace much later accidentally balances the original error. The parser rejects malformed fragments and validates each recovered game independently. A later prefetch failure is queued after earlier batches so those batches can still commit. Duplicate comparison keeps both records if the editor cannot establish canonical equality, rather than aborting the database import or discarding an unverified match.

Each persisted batch has compressed header dictionaries with inverted postings for players, events, dates, ECO and results; a Bloom filter; and a 24-byte-per-entry native index. Position identity combines the Polyglot key with an independent 64-bit board/rights verifier. These are hash-based indexes, not a mathematical guarantee against collisions. C++ performs bounded binary searches through WORKERFS. Frequently occurring positions also have precomputed mainline statistics, so opening the move tree does not fetch every game. Repetitions and annotated alternatives do not inflate mainline counts.

IndexedDB transactions publish source bytes, headers, game revisions and indexes together. Edits rebuild only the affected bounded batch. Cross-tab revision checks prevent stale replacement; reader snapshots are retried if a batch changed during a read. Fingerprints identify duplicate candidates, which are compared as canonical PGNs before being discarded. Cancellation stops between committed batches, leaving completed work usable. Separate reader and writer workers keep browsing responsive while native parsing continues; the UI shows the first saved batch before the full import finishes. Data and all computation remain on the client.

Existing databases and small first imports continue using the older row-based format in `database.worker.ts`/`chessdb.ts`. They remain readable and editable. Reopening an old database does not automatically migrate or replace its data; open the source file as a **new database** to use bulk storage for an existing large reference collection. Once a database uses bulk storage, later imports, edits, copies and rebuilds use it too.

Both formats search variations and final positions. Opening statistics count distinct **mainline games per move**, not visits caused by repetition. Unknown results contribute to game counts but not wins/draws/losses. Only bounded input/index batches are copied into the WASM heap. Storage is browser-local IndexedDB, not OPFS; no SQL service or server is involved.

Source and license are under `vendor/chess_db/`; generated modules are under `public/chessdb/`. Rebuild with Emscripten 4.0.23 using `npm run build:chessdb` (or `EMXX=/path/to/em++ npm run build:chessdb`). The Freebase copy adds final-position markers, legal en-passant normalization, raw offset queries, FEN-start support, bounded EOF probing, and one-time initialization. It is independent of the desktop executable. The internal index includes zero-move membership markers and is not offered as a standard Polyglot book export.

### Scoutfish browser adapter

`scout-query.ts` validates queries; `scout-index.ts` manages retained indexes; `scoutfish.ts` loads the C++ WASM evaluator inside the database worker. Each bulk segment stores a versioned move stream with source offsets, initial FEN, results and native 16-bit moves. Header and exact-position candidates restrict the games replayed. Bounded segments are read into WASM once, and cancellation yields between segments. Small row-based databases cache one index per game. No server, native executable or shared-memory browser capability is required.

Matching source, provenance and adaptation notes are in `vendor/scoutfish/`; runtime files are in `public/scoutfish/`. The port retains Scoutfish's query decoding and bitboard condition evaluation, adds FEN roots and geometric attacks, and fixes sequence traversal, capture and promotion matching. Build and compare with:

```sh
EMXX=/path/to/em++ npm run build:chessdb
EMXX=/path/to/em++ npm run build:scoutfish
npm run test:scoutfish-native
```

The comparison compiles the vendored source natively, checks byte-identical compact indexes and identical query results, and independently asserts expected matches. It is not a claim that an unmodified upstream Scoutfish binary has all of the port's extensions.

## Development and license

See [CONTRIBUTING.md](CONTRIBUTING.md) for development checks and the [ChessBase 13 audit](docs/CHESSBASE13_AUDIT.md) for import format limitations.

Freebase is licensed under [GPL-3.0-or-later](LICENSE). [THIRD_PARTY.md](THIRD_PARTY.md) records dependency licenses, engine source archives, and build details. When distributing a build, provide the Freebase source revision used for the build and keep the corresponding engine sources available with the engine binaries.
