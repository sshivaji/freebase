import { beforeEach, expect, it, vi } from "vitest";
const engine = vi.hoisted(() => ({ calls: [] as { node: number; config: any }[], closed: 0, score: (node: number) => node === 2 ? 160 : 0, bound: undefined as string | undefined }));
vi.mock("./engine", async (original) => ({
  ...await original<typeof import("./engine")>(),
  BrowserEngine: class {
    async search(_tree: unknown, node: number, config: unknown) {
      engine.calls.push({ node, config });
      return [{ score: { type: "cp", value: engine.score(node) }, depth: 12, multipv: 1, pv: node === 2 ? ["f1c4", "g8f6"] : node === 3 ? ["g8f6"] : [], bound: engine.bound }];
    }
    close() { engine.closed++; }
  },
}));
import { analyzeGame, analysisMoves } from "./analysis";
import { parseGame, serializeGame } from "./model";
const study = () => parseGame("1.e4 {Keep} e5 2.Nf3 Nc6 3.Bb5 a6 *");
beforeEach(() => { engine.calls = []; engine.closed = 0; engine.score = (node) => node === 2 ? 160 : 0; engine.bound = undefined; });

it("analyzes only the chosen side/range with its correct parent and time budget", async () => {
  const tree = study(), checkpoint = vi.fn();
  await analyzeGame(tree, "lite", 18, new AbortController().signal, checkpoint, { side: "white", fromMove: 2, toMove: 2, timeMs: 500 });
  expect(engine.calls.map((c) => c.node)).toEqual([2, 3]);
  expect(engine.calls.every((c) => c.config.time === 500)).toBe(true);
  expect(tree.nodes[1].comment).toBe("Keep");
  expect(tree.nodes[3].comment).toContain("[%eval 0.00,12]");
  expect(tree.nodes[3].nags).toContain(2);
  expect(tree.nodes[4].comment).toBe("");
  expect(tree.nodes.some((n) => n.san === "Bc4")).toBe(true);
  expect(checkpoint.mock.calls[0].slice(1)).toEqual([1, 1]);
  const once = serializeGame(tree);
  await analyzeGame(tree, "lite", 18, new AbortController().signal, checkpoint, { side: "white", fromMove: 2, toMove: 2 });
  expect(serializeGame(tree)).toBe(once);
});

it("measures Black's mistakes from White scores and can suppress alternative branches", async () => {
  engine.score = (node) => node === 4 ? 160 : 0;
  const tree = study(), count = tree.nodes.length;
  await analyzeGame(tree, "lite", 12, new AbortController().signal, async () => {}, { side: "black", fromMove: 2, toMove: 2, alternatives: false });
  expect(engine.calls.map((c) => c.node)).toEqual([3, 4]);
  expect(tree.nodes[4].nags).toContain(2);
  expect(tree.nodes.length).toBe(count);
  expect(tree.nodes[4].comment).toContain("[%eval 1.60");
});

it("does not treat an engine bound as an exact loss and respects cancellation", async () => {
  engine.bound = "lower";
  const tree = study(), controller = new AbortController();
  await analyzeGame(tree, "lite", 12, controller.signal, async () => { controller.abort(); }, { fromMove: 2 });
  expect(tree.nodes[3].nags).toEqual([]);
  expect(engine.calls.map((c) => c.node)).toEqual([2, 3]);
  expect(engine.closed).toBeGreaterThan(0);
  engine.calls = [];
  await analyzeGame(study(), "lite", 12, controller.signal, async () => {});
  expect(engine.calls).toEqual([]);
});

it("uses FEN move numbers for endgames starting with Black, and handles an empty range", () => {
  const tree = parseGame('[FEN "7k/8/8/8/8/8/p7/7K b - - 0 83"]\n83...a1=Q+ 84.Kh2 *');
  expect(analysisMoves(tree, { side: "black", fromMove: 83, toMove: 83 }).map((n) => n.san)).toEqual(["a1=Q+"]);
  expect(analysisMoves(tree, { fromMove: 90 })).toEqual([]);
});
