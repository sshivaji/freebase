import { analysisKey, cachedAnalysis, saveAnalysis, clearAnalysisCache } from "./analysis-cache";
import { useEffect, useRef, useState } from "react";
import {
  BrowserEngine,
  type EngineLine,
  type EngineMode,
  engineName,
  pvSan,
  scoreText,
  uciPosition,
} from "./engine";
import { moveLabel, type GameTree } from "./model";
import { EngineMove } from "./EngineMove";
import { ENGINES, savedEngine } from "./engine-catalog";
import { EngineOptions } from "./EngineOptions";
import { savedAnalysisParameters, saveAnalysisParameters, type EngineParameters } from "./engine-options";

export interface EngineOrigin { tree: GameTree; current: number }
interface EnginePanelProps extends EngineOrigin {
  orientation: "white" | "black";
  locked: boolean;
  onLine: (moves: string[], origin?: EngineOrigin) => void;
  onInsertBestMove: (move: string, origin?: EngineOrigin) => void;
  onSaveLine: (line: EngineLine, engine: string, origin?: EngineOrigin) => void;
  onPosition: (origin: EngineOrigin) => void;
  onAnalyze: (mode: EngineMode, depth: number) => void;
  onPlay: (mode: EngineMode, skill: number) => void;
  onPractice: (mode: EngineMode, skill: number) => void;
}

export function EnginePanel(props: EnginePanelProps) {
  const [pinned, setPinned] = useState<EngineOrigin | null>(null);
  const [compare, setCompare] = useState(false);
  const origin = pinned || { tree: props.tree, current: props.current };
  const pinnedMove = pinned?.tree.nodes[pinned.current];
  const common = { ...props, ...origin, onLine: (moves: string[]) => props.onLine(moves, origin),
    onInsertBestMove: (move: string) => props.onInsertBestMove(move, origin),
    onSaveLine: (line: EngineLine, engine: string) => props.onSaveLine(line, engine, origin) };
  return <>
    <div className="fb-engine-workspace">
      <button aria-pressed={!!pinned} onClick={() => setPinned(pinned ? null : { tree: props.tree, current: props.current })}>
        {pinned ? "Follow board" : "Lock position"}
      </button>
      <button aria-pressed={compare} onClick={() => setCompare(!compare)}>
        {compare ? "Remove comparison" : "Compare engines"}
      </button>
      {pinned && <span>Locked at {pinnedMove?.parent === null ? "starting position" : moveLabel(pinned.tree, pinned.current)}.
        {" "}<button onClick={() => props.onPosition(pinned)}>Return to position</button></span>}
    </div>
    <EngineSearchPanel {...common} />
    {compare && <EngineSearchPanel {...common} secondary />}
  </>;
}

function EngineSearchPanel({ tree, current, orientation, locked, onLine, onInsertBestMove, onSaveLine, onAnalyze, onPlay, onPractice, secondary = false }: EnginePanelProps & { secondary?: boolean }) {
  const [mode, setMode] = useState<EngineMode>(() => secondary ? "berserk" : savedEngine()),
    [enabled, setEnabled] = useState(secondary),
    [depth, setDepth] = useState(18),
    [count, setCount] = useState(3),
    [hash, setHash] = useState(32);
  const [lines, setLines] = useState<EngineLine[]>([]),
    [resultPosition, setResultPosition] = useState(""),
    [status, setStatus] = useState("Engine is off"),
    [error, setError] = useState(""),
    [settings, setSettings] = useState(false),
    [skill, setSkill] = useState(10);
  const [remember, setRemember] = useState(() => { try { return localStorage.getItem("freebase.rememberAnalysis") !== "false"; } catch { return true; } });
  const [refresh, setRefresh] = useState(0);
  const [cacheNote, setCacheNote] = useState("");
  const [parametersByEngine, setParametersByEngine] = useState(() => Object.fromEntries(Object.keys(ENGINES).map((key) => [key, savedAnalysisParameters(key as EngineMode)])) as Record<EngineMode, EngineParameters>);
  const parameters = parametersByEngine[mode];
  const bypassCache = useRef(false);
  const engine = useRef<BrowserEngine | null>(null);
  const position = uciPosition(tree, current);
  useEffect(() => {
    try { if (!secondary) localStorage.setItem("freebase.engine", mode); } catch { /* Optional preference. */ }
  }, [mode, secondary]);
  useEffect(() => {
    if (!enabled || locked) {
      engine.current?.close();
      engine.current = null;
      setLines([]);
      setError("");
      setStatus(locked ? "Paused during game analysis" : "Engine is off");
      return;
    }
    let disposed = false;
    const bypass = bypassCache.current;
    bypassCache.current = false;
    setCacheNote("");
    setStatus(`Loading ${engineName(mode)}…`);
    setLines([]);
    setError("");
    const timer = setTimeout(async () => {
      const fen = tree.nodes[current].fen;
      const key = analysisKey(mode, position, { depth, lines: count, hash, parameters });
      if (remember && !bypass) {
        try {
          const saved = await cachedAnalysis(key, fen);
          if (disposed) return;
          if (saved) {
            setResultPosition(position);
            setLines(saved.lines);
            setStatus(`Search complete · saved ${new Date(saved.savedAt).toLocaleString()}`);
            return;
          }
        } catch { if (!disposed) setCacheNote("Saved analysis is unavailable; searching normally."); }
      }
      if (disposed) return;
      const e = new BrowserEngine(mode);
      engine.current = e;
      e.search(tree, current, { depth, lines: count, hash, parameters }, (info) => {
        if (disposed) return;
        setStatus("Analyzing locally");
        setResultPosition(position);
        setLines((old) =>
          [...old.filter((v) => v.multipv !== info.multipv), info].sort(
            (a, b) => a.multipv - b.multipv,
          ),
        );
      })
        .then(async (result) => {
          if (disposed) return;
          setStatus("Search complete");
          if (remember) {
            try { await saveAnalysis(key, fen, result); }
            catch { if (!disposed) setCacheNote("Analysis is available, but could not be saved in this browser."); }
          }
        })
        .catch((err) => {
          if (!disposed) {
            setError(err.message);
            setStatus("Engine stopped");
          }
        });
    }, 180);
    return () => {
      disposed = true;
      clearTimeout(timer);
      engine.current?.close();
      engine.current = null;
    };
  }, [enabled, mode, position, depth, count, hash, locked, remember, refresh, parameters]);
  const fen = tree.nodes[current].fen;
  const bestMove = resultPosition === position ? lines.find((line) => line.multipv === 1)?.pv[0] : undefined;
  return (
    <section className="fb-engine" aria-label={secondary ? "Comparison engine" : "Primary engine"} data-position={position}>
      <div className="fb-section-head">
        <div>
          <select aria-label={secondary ? "Comparison engine" : "Engine"} value={mode} disabled={locked}
            onChange={(e) => setMode(e.target.value as EngineMode)}>
            {Object.entries(ENGINES).map(([id, engine]) => (
              <option key={id} value={id}>{engine.name} · {engine.size}</option>
            ))}
          </select>
          <span className="fb-muted">{status} · + White / − Black</span>
        </div>
        <div className="fb-actions">
          <button disabled={locked || !bestMove} title="Add only the best move at the analyzed position without moving the board"
            onClick={() => { if (bestMove) onInsertBestMove(bestMove); }}>Insert best move</button>
          {enabled && <button disabled={locked || !status.startsWith("Search complete")} onClick={() => { bypassCache.current = true; setRefresh((n) => n + 1); }}>Search again</button>}
          <button
            onClick={() => setSettings(!settings)}
            aria-expanded={settings}
          >
            Settings
          </button>
          <button
            className={enabled ? "" : "primary"}
            disabled={locked}
            onClick={() => setEnabled(!enabled)}
          >
            {enabled ? "Stop" : "Start analysis"}
          </button>
        </div>
      </div>
      {settings && (
        <div className="fb-engine-settings">
          <label>
            Depth
            <input
              type="number"
              min={4}
              max={30}
              value={depth}
              onChange={(e) =>
                setDepth(Math.max(4, Math.min(30, Number(e.target.value))))
              }
            />
          </label>
          <label>
            Lines
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            >
              {[1, 2, 3, 5].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          {ENGINES[mode].adjustableHash ? <label>
            Hash
            <select
              value={hash}
              onChange={(e) => setHash(Number(e.target.value))}
            >
              {[16, 32, 64, 128, 256].map((n) => (
                <option key={n} value={n}>
                  {n} MB
                </option>
              ))}
            </select>
          </label> : <span className="fb-muted">Hash: 16 MB</span>}
          <label className="fb-check"><input type="checkbox" checked={remember} onChange={(event) => {
            const value = event.target.checked;
            setRemember(value);
            try { localStorage.setItem("freebase.rememberAnalysis", String(value)); } catch { /* Optional preference. */ }
          }} />Remember analysis</label>
          <button onClick={async () => {
            setEnabled(false);
            try { await clearAnalysisCache(); setCacheNote("Saved engine analysis cleared. Game annotations are unchanged."); }
            catch { setCacheNote("Unable to clear saved analysis."); }
          }}>Clear saved analysis</button>
          <p className="fb-muted">Completed searches are kept locally for up to 2,000 positions and settings. Search again refreshes a result.</p>
          <EngineOptions key={mode} mode={mode} value={parameters} disabled={locked} onApply={(values) => {
            saveAnalysisParameters(mode, values);
            setParametersByEngine((all) => ({ ...all, [mode]: values }));
          }} />
          <p className="fb-muted">
            {ENGINES[mode].description} Runs in this browser; downloaded when selected for analysis or play.
            {" "}<a href={ENGINES[mode].source.startsWith("https:") ? ENGINES[mode].source : import.meta.env.BASE_URL + ENGINES[mode].source}
              target="_blank" rel="noreferrer">Engine source</a>
          </p>
        </div>
      )}
      {cacheNote && <p className="fb-muted">{cacheNote}</p>}
      {error && (
        <p role="alert" className="fb-error">
          {error}
        </p>
      )}
      <div className="fb-engine-lines">
        {lines.length && resultPosition === position ? (
          lines.map((line) => (
            <div className="fb-pv" key={line.multipv}>
              <div>
                <b>{scoreText(line.score)}</b>
                <small>depth {line.depth}</small>
              </div>
              <div>
                {pvSan(fen, line.pv)
                  .slice(0, 14)
                  .map((m, i) => (
                    <EngineMove
                      key={i}
                      move={m}
                      orientation={orientation}
                      onClick={() => onLine(line.pv.slice(0, i + 1))}
                    />
                  ))}
                {line.wdl && <small className="fb-pv-wdl" title="Engine win/draw/loss model from White's perspective, not a predicted human result">W/D/L {line.wdl.map((n) => `${(n / 10).toFixed(1)}%`).join(" / ")}</small>}
                <button className="fb-save-pv" disabled={locked} aria-label={`Save engine line ${line.multipv}`}
                  title="Add the full variation and its root evaluation without moving the board."
                  onClick={() => onSaveLine(line, engineName(mode))}>Save line</button>
              </div>
            </div>
          ))
        ) : (
          <p className="fb-empty">
            Find candidate moves and compare their continuations.
          </p>
        )}
      </div>
      {!secondary && <div className="fb-engine-footer">
        <button
          disabled={locked}
          onClick={() => {
            setEnabled(false);
            onAnalyze(mode, Math.min(depth, 18));
          }}
        >
          Analyze whole game…
        </button>
        {ENGINES[mode].skill ? <label>
          Play strength
          <select
            value={skill}
            onChange={(e) => setSkill(Number(e.target.value))}
          >
            {[0, 5, 10, 15, 20].map((n) => (
              <option key={n} value={n}>
                Skill {n}
              </option>
            ))}
          </select>
        </label> : <span className="fb-muted">Play at full strength</span>}
        <button
          disabled={locked}
          onClick={() => {
            setEnabled(false);
            onPlay(mode, skill);
          }}
        >
          Play from here
        </button>
        <button disabled={locked} onClick={() => { setEnabled(false); onPractice(mode, skill); }}>Practice options…</button>
      </div>}
    </section>
  );
}
