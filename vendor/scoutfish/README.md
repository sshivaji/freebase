# Scoutfish browser port

GPL-3.0-or-later. Source: https://github.com/sshivaji/scoutfish,
commit recorded in `SOURCE.json` (including each original file's SHA-256).
That fork derives from pychess/Scoutfish and Stockfish and adds CQL-style
piece masks. Original copyright notices and JSON library notices are retained.
`json.hpp` carries Niels Lohmann's MIT notice.

This is the actual C++ query parser, bitboards, position representation, move
generator and condition evaluator compiled to WebAssembly, not a JavaScript
emulation or a server request. Full CQL syntax is not supported.

Freebase adaptations:

- `freebase.cpp` reads a bounded, versioned main-line index from the existing
  `chess_db` PGN decoder. `FBSCOUT1` stores byte offsets, result, initial FEN,
  move count and native 16-bit moves (all integer fields big-endian). A new
  database generates it alongside its position index. Older segments build
  it lazily; source game IDs and active/deleted masks remain authoritative.
- `thread.h` supplies the single-worker context. No native thread pool,
  engine search/evaluation tables, UCI loop or tablebases are needed. The PGN
  repair parser is omitted in favor of Freebase's shared legal decoder.
- `scout.cpp` retains upstream rule decoding, designator parsing and bitboard
  matching. Its traversal uses bounded heap states, FEN roots, legal null
  plies and independent sequence prefixes. This fixes the original fixed
  1024-state stack, end-of-game move execution, skipped FEN games and lost
  sequence/overlapping-streak matches. Capture matching reads the captured
  piece after the move; SAN matches capture files, disambiguation, castling
  side and promotion type. Check/mate suffixes remain ignored by move rules.
- `empty` and `attack` add empty masks and geometric attacker/target pairs.
  Sliding blockers matter; pins do not remove geometric attacks. This is
  not an engine claim about whether a capture is safe or a sacrifice works.
- `position.cpp` removes engine prefetch/tablebase diagnostics and unused
  permissive SAN repair. Null moves advance the replay count and clear the
  previous captured piece. Standard chess only.
- Strict validation rejects malformed/unknown keys, excessive sequence sizes
  and filesystem/output commands before entering Scout's parser. Main lines
  only; side variations never become false played-game sequences.

Rebuild with Emscripten 4.0.23:

```
EMXX=/path/to/em++ npm run build:scoutfish
EMXX=/path/to/em++ npm run build:chessdb
npm run test:scoutfish-native
```

The native agreement test compiles this exact source with `c++`, compares the
compact index byte-for-byte, and checks identical queries/results against the
WASM build. Tests also assert expected chess positions independently, including
promotions, en passant, material, attack blockers and sequences. No binary or
source dependency on the parent ChessFighter repository is required.
