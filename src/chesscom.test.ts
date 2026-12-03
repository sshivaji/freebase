import { afterEach, expect, it, vi } from "vitest";
import { chesscomRequest, downloadChesscomGames } from "./chesscom";

afterEach(() => vi.unstubAllGlobals());
const root = "https://api.chess.com/pub/player/learner/games";
const game = (id: number, extra = {}) => ({
  uuid: String(id), rules: "chess", end_time: id,
  pgn: `[Event "Game ${id}"]\n[White "José"]\n\n1. e4 {[%clk 0:03:00]} e5 1-0`, ...extra,
});

it("selects the latest unique standard games across months and stops at the requested count", async () => {
  const requested: string[] = [];
  const responses: Record<string, unknown> = {
    [`${root}/archives`]: { archives: [`${root}/2026/09`, `${root}/2026/08`, `${root}/2026/10`, `${root}/2026/10`] },
    [`${root}/2026/10`]: { games: [game(5), game(9, { rules: "chess960" }), game(6), game(6), game(8, { pgn: "" })] },
    [`${root}/2026/09`]: { games: [game(1), game(3), game(2), game(4)] },
  };
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    requested.push(url);
    expect(options.credentials).toBe("omit");
    expect(options.signal).toBeInstanceOf(AbortSignal);
    return Response.json(responses[url]);
  });
  vi.stubGlobal("fetch", fetch);
  const result = await downloadChesscomGames(" @Learner ", 4, new AbortController().signal, () => {});
  expect(result.username).toBe("learner");
  expect(result.pgn).toBe([6, 5, 4, 3].map((id) => game(id).pgn).join("\n\n"));
  expect(requested).toEqual([`${root}/archives`, `${root}/2026/10`, `${root}/2026/09`]);
});

it("validates inputs and rejects archive links outside the public API", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ archives: ["https://example.com/private"] }));
  vi.stubGlobal("fetch", fetch);
  for (const [username, count] of [["", 100], ["../learner", 100], ["learner", 0], ["learner", 1.5], ["learner", 10001]] as const)
    await expect(downloadChesscomGames(username, count, new AbortController().signal, () => {})).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  expect(chesscomRequest(" @Test-User ", 100).username).toBe("test-user");
  await expect(downloadChesscomGames("learner", 100, new AbortController().signal, () => {})).rejects.toThrow("invalid archive link");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("cancels between months without returning a partial download", async () => {
  const abort = new AbortController();
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ archives: [`${root}/2026/09`, `${root}/2026/10`] }))
    .mockResolvedValueOnce(Response.json({ games: [game(1)] }));
  vi.stubGlobal("fetch", fetch);
  await expect(downloadChesscomGames("learner", 100, abort.signal, (message) => {
    if (message.startsWith("Downloaded")) abort.abort();
  })).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("does not silently return partial data when an older month fails", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ archives: [`${root}/2026/09`, `${root}/2026/10`] }))
    .mockResolvedValueOnce(Response.json({ games: [game(1)] }))
    .mockResolvedValueOnce(new Response("Too many requests", { status: 429 })));
  await expect(downloadChesscomGames("learner", 100, new AbortController().signal, () => {})).rejects.toThrow("limiting downloads");
});
