// https://www.chess.com/news/view/published-data-api
export const DEFAULT_CHESSCOM_GAMES = 100;
export const MAX_CHESSCOM_GAMES = 10000;

export function chesscomRequest(input: string, count: number) {
  const username = input.trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(username))
    throw new Error("Enter a Chess.com username, using letters, numbers, underscores or hyphens.");
  if (!Number.isInteger(count) || count < 1 || count > MAX_CHESSCOM_GAMES)
    throw new Error(`Choose between 1 and ${MAX_CHESSCOM_GAMES.toLocaleString()} games.`);
  return { username, url: `https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/archives` };
}

async function readArchive(url: string, signal: AbortSignal): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json" },
      credentials: "omit", referrerPolicy: "no-referrer", signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Could not reach Chess.com. Check your connection and try again.");
  }
  if (response.status === 404 || response.status === 410)
    throw new Error(`Chess.com could not find this player or game archive (HTTP ${response.status}). Check the username, or try again later.`);
  if (response.status === 429)
    throw new Error("Chess.com is limiting downloads. Please wait before trying again.");
  if (!response.ok)
    throw new Error(`Chess.com could not export these games (HTTP ${response.status}). Try again later.`);
  let data: unknown;
  try {
    data = await response.json();
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Chess.com returned an unreadable game archive. Try again later.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("Chess.com returned an unexpected game archive. Try again later.");
  return data as Record<string, unknown>;
}

interface ArchivedGame {
  pgn: string;
  end_time: number;
  rules: "chess";
  uuid?: string;
  url?: string;
}

function isStandardGame(game: unknown): game is ArchivedGame {
  if (!game || typeof game !== "object") return false;
  const g = game as Record<string, unknown>;
  return g.rules === "chess" && typeof g.pgn === "string" && g.pgn.trim().length > 0
    && typeof g.end_time === "number" && Number.isFinite(g.end_time) && g.end_time > 0;
}

export async function downloadChesscomGames(
  input: string,
  count: number,
  signal: AbortSignal,
  onProgress: (message: string) => void,
) {
  const { username, url } = chesscomRequest(input, count);
  onProgress(`Finding ${username}’s Chess.com game archives…`);
  const index = await readArchive(url, signal);
  if (!Array.isArray(index.archives))
    throw new Error("Chess.com returned an unexpected archive list. Try again later.");
  // Only fetch monthly public API paths, even if the upstream list is malformed.
  // The player in these URLs may differ after a Chess.com username change.
  if (!index.archives.every((entry) => typeof entry === "string" &&
    /^https:\/\/api\.chess\.com\/pub\/player\/[a-z0-9_-]+\/games\/\d{4}\/(0[1-9]|1[0-2])$/i.test(entry)))
    throw new Error("Chess.com returned an invalid archive link. Try again later.");
  const archives = [...new Set(index.archives as string[])]
    .sort((a, b) => b.slice(-7).localeCompare(a.slice(-7)));
  const games: ArchivedGame[] = [];
  const seen = new Set<string>();
  // Chess.com asks clients to make serial requests. Read only as many months as needed.
  for (const archive of archives) {
    signal.throwIfAborted();
    onProgress(`Reading Chess.com games from ${archive.slice(-7)}… ${games.length} of ${count} found`);
    const month = await readArchive(archive, signal);
    if (!Array.isArray(month.games))
      throw new Error("Chess.com returned an unexpected monthly archive. Try again later.");
    const candidates = month.games.filter(isStandardGame).sort((a, b) => b.end_time - a.end_time);
    for (const game of candidates) {
      const key = typeof game.uuid === "string" && game.uuid ? game.uuid
        : typeof game.url === "string" && game.url ? game.url : game.pgn.trim();
      if (seen.has(key)) continue;
      seen.add(key);
      games.push(game);
      if (games.length === count) break;
    }
    onProgress(`Downloaded ${games.length} of ${count} Chess.com games`);
    if (games.length === count) break;
  }
  signal.throwIfAborted();
  if (!games.length)
    throw new Error(`No completed standard games were found for “${username}” on Chess.com.`);
  games.sort((a, b) => b.end_time - a.end_time);
  return { username, pgn: games.map((game) => game.pgn.trim()).join("\n\n") };
}
