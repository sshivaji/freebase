// https://lichess.org/api#tag/Games/operation/apiGamesUser
export const DEFAULT_LICHESS_GAMES = 100;
export const MAX_LICHESS_GAMES = 10000;

export function lichessUsername(input: string) {
  const username = input.trim().replace(/^@/, "");
  if (!/^[a-zA-Z0-9_-]{2,30}$/.test(username))
    throw new Error("Enter a Lichess username, using letters, numbers, underscores or hyphens.");
  return username;
}

export function lichessRequest(input: string, count: number) {
  const username = lichessUsername(input);
  if (!Number.isInteger(count) || count < 1 || count > MAX_LICHESS_GAMES)
    throw new Error(`Choose between 1 and ${MAX_LICHESS_GAMES.toLocaleString()} games.`);
  const params = new URLSearchParams({
    max: String(count), sort: "dateDesc",
    perfType: "ultraBullet,bullet,blitz,rapid,classical,correspondence",
    ongoing: "false", finished: "true", moves: "true", tags: "true",
    clocks: "true", evals: "true", opening: "true", literate: "true",
  });
  return { username, url: `https://lichess.org/api/games/user/${encodeURIComponent(username)}?${params}` };
}

export async function downloadLichessGames(
  input: string,
  count: number,
  signal: AbortSignal,
  onProgress: (bytes: number) => void,
) {
  const { username, url } = lichessRequest(input, count);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/x-chess-pgn" },
      credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Could not reach Lichess. Check your connection and try again.");
  }
  if (response.status === 404)
    throw new Error(`Lichess could not find or export games for “${username}” (HTTP 404). Check the username, or try again later.`);
  if (response.status === 429)
    throw new Error("Lichess is limiting downloads. Wait at least a minute before trying again.");
  if (!response.ok)
    throw new Error(`Lichess could not export these games (HTTP ${response.status}). Try again later.`);

  const reader = response.body?.getReader();
  if (!reader) throw new Error("Lichess returned no game data. Try again later.");
  const chunks: string[] = [];
  const decoder = new TextDecoder();
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 64 * 1024 * 1024) {
        await reader.cancel();
        throw new Error("This Lichess download is too large. Try importing fewer games.");
      }
      chunks.push(decoder.decode(value, { stream: true }));
      onProgress(bytes);
    }
    chunks.push(decoder.decode());
  } finally {
    reader.releaseLock();
  }
  signal.throwIfAborted();
  const pgn = chunks.join("").trim();
  if (!pgn)
    throw new Error(`No completed standard games were found for “${username}”.`);
  if (!/^\[Event\s+"/m.test(pgn))
    throw new Error("Lichess did not return a PGN game export. Try again later.");
  return { username, pgn };
}
