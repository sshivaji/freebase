import { DEFAULT_LICHESS_GAMES, MAX_LICHESS_GAMES, lichessRequest, downloadLichessGames } from "./lichess";
import { DEFAULT_CHESSCOM_GAMES, MAX_CHESSCOM_GAMES, chesscomRequest, downloadChesscomGames } from "./chesscom";

export type OnlineProvider = "lichess" | "chesscom";
interface GameSource {
  label: string;
  defaultCount: number;
  maxCount: number;
  username: (input: string, count: number) => string;
  download: (input: string, count: number, signal: AbortSignal, progress: (message: string) => void) => Promise<{ username: string; pgn: string }>;
}

export const gameSources: Record<OnlineProvider, GameSource> = {
  lichess: {
    label: "Lichess", defaultCount: DEFAULT_LICHESS_GAMES, maxCount: MAX_LICHESS_GAMES,
    username: (input, count) => lichessRequest(input, count).username,
    download: (input, count, signal, progress) => downloadLichessGames(input, count, signal, (bytes) => {
      progress(`Downloading ${input}’s games from Lichess… ${Math.ceil(bytes / 1024).toLocaleString()} KB received`);
    }),
  },
  chesscom: {
    label: "Chess.com", defaultCount: DEFAULT_CHESSCOM_GAMES, maxCount: MAX_CHESSCOM_GAMES,
    username: (input, count) => chesscomRequest(input, count).username,
    download: downloadChesscomGames,
  },
};
