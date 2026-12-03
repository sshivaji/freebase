import { afterEach, expect, test, vi } from "vitest";
import { BrowserEngine } from "./engine";
import { blankGame } from "./model";
afterEach(() => vi.unstubAllGlobals());
test("computer play uses UCI bestmove even when the analysis PV recommends another move", async () => {
  let response = ["info depth 5 score cp 20 pv e2e4 e7e5", "bestmove d2d4 ponder d7d5"];
  class Worker {
    onmessage: ((event: { data: string }) => void) | null = null;
    onerror = null;
    postMessage(command: string) {
      const emit = (data: string) => queueMicrotask(() => this.onmessage?.({ data }));
      if (command === "uci") emit("uciok");
      else if (command === "isready") emit("readyok");
      else if (command.startsWith("go ")) response.forEach(emit);
    }
    terminate() {}
  }
  vi.stubGlobal("Worker", Worker);
  const engine = new BrowserEngine();
  try {
    expect((await engine.search(blankGame(), 0, { depth: 5 }))[0].pv[0]).toBe("e2e4");
    expect(await engine.play(blankGame(), 0, { time: 100, skill: 0 })).toBe("d2d4");
    response = ["bestmove g1f3"];
    expect(await engine.play(blankGame(), 0, { time: 100 })).toBe("g1f3");
    response = ["bestmove e2e5"];
    await expect(engine.play(blankGame(), 0, { time: 100 })).rejects.toThrow();
    response = ["bestmove (none)"];
    await expect(engine.play(blankGame(), 0, { time: 100 })).rejects.toThrow("did not return a move");
  } finally { engine.close(); }
});
