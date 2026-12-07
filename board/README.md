# Chesswizard Analysis Board

The board runs locally in the browser. Open a single-game PGN, paste a FEN, or play any legal move to add a variation. Select **Save for offline use** once to cache the board and Stockfish Lite. The Freechess Position Coach extension can open practice or a repertoire build from the selected position and optionally share that position with an MCP connector.

## Build

Use Node 20.19 or newer.

```sh
npm ci --ignore-scripts
npm run build:board
```

Serve `.local-data/board/` under `/board/` over HTTPS. The service worker is scoped to that route. The Stockfish Lite browser engine comes from the locked Stockfish npm package. Its corresponding source is available from the engine source link on the board.
