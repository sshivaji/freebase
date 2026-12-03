import {
  BrowserEngine,
  type EngineMode,
  type EngineLine,
  scoreText,
  engineName,
} from "./engine";
import { type GameTree, mainline, playMove } from "./model";
import { savedAnalysisParameters } from "./engine-options";

export interface AnalysisOptions {
  side?: "both" | "white" | "black";
  fromMove?: number;
  toMove?: number;
  timeMs?: number;
  mistakeCp?: number;
  alternatives?: boolean;
}
export function analysisMoves(tree: GameTree, options: AnalysisOptions = {}) {
  return mainline(tree).filter((n) => {
    const fen = tree.nodes[n.parent!].fen.split(" "), move = Number(fen[5]);
    return move >= (options.fromMove || 1) && move <= (options.toMove || Infinity) &&
      (!options.side || options.side === "both" || fen[1] === (options.side === "white" ? "w" : "b"));
  });
}
/** Analyze a snapshot and checkpoint after every selected move; the caller owns persistence. */
export async function analyzeGame(
  tree: GameTree,
  mode: EngineMode,
  depth: number,
  signal: AbortSignal,
  checkpoint: (tree: GameTree, finished: number, total: number) => Promise<void>,
  options: AnalysisOptions = {},
) {
  const path = analysisMoves(tree, options);
  if (signal.aborted || !path.length) return;
  const engine = new BrowserEngine(mode);
  const stop = () => engine.close();
  signal.addEventListener("abort", stop);
  const comparable = (s: EngineLine) =>
    s.score.type === "cp" ? s.score.value : (s.score.value < 0 || Object.is(s.score.value, -0) ? -1 : 1) * 100000;
  const config = { depth, time: options.timeMs, lines: 1, parameters: savedAnalysisParameters(mode) };
  const threshold = options.mistakeCp ?? 100;
  try {
    let previousId = -1, previous: EngineLine | undefined;
    for (let i = 0; i < path.length; i++) {
      if (signal.aborted) break;
      const n = path[i];
      const before = previousId === n.parent ? previous : (await engine.search(tree, n.parent!, config))[0];
      if (signal.aborted) break;
      const after = (await engine.search(tree, n.id, config))[0];
      if (after) {
        const evalValue = after.score.type === "cp" ? (after.score.value / 100).toFixed(2)
          : "#" + (Object.is(after.score.value, -0) ? "-0" : after.score.value);
        n.comment = n.comment.replace(/\s*\[%eval [^\]]*\]/g, "").trim() + ` [%eval ${evalValue},${after.depth}]`;
        if (before && !before.bound && !after.bound) {
          const sign = tree.nodes[n.parent!].fen.split(" ")[1] === "w" ? 1 : -1;
          const loss = (comparable(before) - comparable(after)) * sign;
          if (loss >= threshold && before.pv[0] && before.pv[0] !== n.uci) {
            if (!n.nags.some((n) => [2, 4, 6].includes(n)))
              n.nags.push(loss >= Math.max(250, threshold * 2.5) ? 4 : 2);
            if (options.alternatives !== false) {
              let parent = n.parent!;
              for (const uci of before.pv.slice(0, 12)) {
                try { parent = playMove(tree, parent, uci); } catch { break; }
              }
              if (parent !== n.parent) {
                const note = `${engineName(mode)} alternative; root evaluation ${scoreText(before.score)}, depth ${before.depth}, White's perspective.`;
                // Rerunning an identical analysis should not repeat its notes.
                if (!tree.nodes[parent].comment.includes(note))
                  tree.nodes[parent].comment = [tree.nodes[parent].comment, note].filter(Boolean).join(" ");
              }
            }
          }
        }
      }
      previous = after; previousId = n.id;
      await checkpoint(tree, i + 1, path.length);
    }
  } catch (e) {
    if (!signal.aborted) throw e;
  } finally {
    signal.removeEventListener("abort", stop);
    engine.close();
  }
}
