import { afterEach, expect, it, vi } from "vitest";
import { downloadLichessGames, lichessRequest } from "./lichess";

afterEach(() => vi.unstubAllGlobals());

it("rejects invalid usernames and limits before issuing a request", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const [username, count] of [["", 100], ["../../api/account", 100], ["User", 0], ["User", 1.5], ["User", 10001]] as const)
    await expect(downloadLichessGames(username, count, new AbortController().signal, () => {})).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  expect(lichessRequest(" @User-name ", 100).username).toBe("User-name");
});

it("keeps PGN intact across stream and UTF-8 boundaries while reporting bytes", async () => {
  const pgn = '[Event "Test"]\n[White "José"]\n\n1. e4 e5 1-0';
  const bytes = new TextEncoder().encode(pgn);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    },
  }))));
  const progress = vi.fn();
  const result = await downloadLichessGames("User", 100, new AbortController().signal, progress);
  expect(result.pgn).toBe(pgn);
  expect(progress).toHaveBeenLastCalledWith(bytes.length);
});

it("rejects interrupted downloads instead of importing a partial response", async () => {
  const abort = new AbortController();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('[Event "Partial"]\n1. e4'));
      abort.abort();
      controller.close();
    },
  }))));
  await expect(downloadLichessGames("User", 100, abort.signal, () => {})).rejects.toMatchObject({ name: "AbortError" });
});
