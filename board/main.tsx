import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Board } from "../src/Board";
import { BrowserEngine, pvSan, scoreText, type EngineLine } from "../src/engine";
import { blankGame, chessAt, mainline, moveLabel, parseGame, pathTo, playMove, positionStatus,
  serializeGame, splitGames, type GameTree } from "../src/model";
import { sharePosition } from "./position";
import { OfflineControl } from "./offline";
import "./style.css";

const draftKey = "chesswizard.board.draft";
const maxPgn = 2 * 1024 * 1024;

function initialTree() {
  try {
    const draft = localStorage.getItem(draftKey);
    if (draft) return parseGame(draft);
  } catch { /* Open a blank board if the saved game is unavailable. */ }
  return blankGame();
}

function App() {
  const [tree, setTree] = useState(initialTree);
  const [current, setCurrent] = useState(0);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [fen, setFen] = useState("");
  const [move, setMove] = useState("");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [lines, setLines] = useState<EngineLine[]>([]);
  const engine = useRef<BrowserEngine>();
  const node = tree.nodes[current];
  const trail = pathTo(tree, current);
  const end = mainline(tree).at(-1)?.id ?? 0;

  useEffect(() => {
    try { localStorage.setItem(draftKey, serializeGame(tree)); }
    catch { setError("This game could not be saved in the browser. Use Download PGN to keep a copy."); }
  }, [tree]);

  useEffect(() => {
    const read = () => document.dispatchEvent(new CustomEvent("freechess:mcp-position", {
      detail: JSON.stringify(sharePosition(tree, current)),
    }));
    document.addEventListener("freechess:mcp-read-position", read);
    return () => document.removeEventListener("freechess:mcp-read-position", read);
  }, [tree, current]);

  useEffect(() => () => engine.current?.close(), []);

  function stop() {
    const active = engine.current;
    engine.current = undefined;
    active?.close();
    setRunning(false);
  }

  function select(next: number) {
    if (next === current) return;
    stop();
    setLines([]);
    setCurrent(next);
  }

  useEffect(() => {
    const navigate = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey ||
          (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, button, [contenteditable]"))) return;
      const id = event.key === "ArrowLeft" ? node.parent : event.key === "ArrowRight" ? node.children[0] : undefined;
      if (id == null) return;
      event.preventDefault();
      select(id);
    };
    window.addEventListener("keydown", navigate);
    return () => window.removeEventListener("keydown", navigate);
  }, [current, node]);

  function replace(next: GameTree) {
    stop();
    setLines([]);
    setTree(next);
    setCurrent(0);
    setError("");
  }

  function play(uciOrSan: string) {
    if (!uciOrSan.trim()) return;
    try {
      const changed = structuredClone(tree);
      const id = playMove(changed, current, uciOrSan.trim());
      setTree(changed);
      select(id);
      setMove("");
      setError("");
    } catch { setError("That move is illegal in this position."); }
  }

  async function load(file: File) {
    try {
      if (file.size > maxPgn) throw new Error("Choose a single-game PGN under 2 MB.");
      const games = splitGames(await file.text());
      if (games.length !== 1) throw new Error("Choose a PGN with one game. Use Freebase for multi-game files.");
      replace(parseGame(games[0]));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not open the PGN."); }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([serializeGame(tree)], { type: "application/x-chess-pgn" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "chesswizard-analysis.pgn";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function analyze() {
    if (engine.current) return;
    const active = new BrowserEngine();
    engine.current = active;
    setRunning(true);
    setLines([]);
    setError("");
    try {
      const result = await active.search(tree, current, { lines: 3, time: 2500 }, line => {
        if (engine.current !== active) return;
        setLines(previous => [...previous.filter(item => item.multipv !== line.multipv), line]
          .sort((a, b) => a.multipv - b.multipv));
      });
      if (engine.current === active) setLines(result);
    } catch (cause) {
      if (engine.current === active) setError(cause instanceof Error ? cause.message : "Could not run Stockfish.");
    } finally {
      if (engine.current === active) stop();
    }
  }

  return <main>
    <header>
      <div><a className="brand" href="/">Chesswizard</a><h1>Analysis board</h1></div>
      <div className="actions"><a href="/free/">Freebase database</a><OfflineControl/></div>
    </header>
    <div className="layout">
      <section aria-label="Chessboard">
        <Board fen={node.fen} orientation={orientation} lastMove={node.uci} comment={node.comment} onMove={play}/>
        <div className="board-controls actions" role="group" aria-label="Replay controls">
          <button aria-label="Starting position" disabled={current === 0} onClick={() => select(0)}>⏮</button>
          <button aria-label="Previous move" disabled={node.parent === null} onClick={() => select(node.parent ?? 0)}>←</button>
          <button aria-label="Next move" disabled={!node.children.length} onClick={() => select(node.children[0])}>→</button>
          <button aria-label="End of main line" disabled={current === end} onClick={() => select(end)}>⏭</button>
          <button onClick={() => setOrientation(o => o === "white" ? "black" : "white")}>Flip board</button>
          <span className="position-status">{positionStatus(chessAt(tree, current))}</span>
        </div>
      </section>
      <section className="panel" aria-label="Analysis and variations">
        <h2>Moves</h2>
        <form className="actions" onSubmit={event => { event.preventDefault(); play(move); }}>
          <label className="sr-only" htmlFor="move">Move</label>
          <input id="move" placeholder="e.g. Nf3" value={move} onChange={event => setMove(event.target.value)} autoComplete="off" spellCheck={false}/>
          <button disabled={!move.trim()}>Play move</button>
        </form>
        <nav className="notation" aria-label="Moves to this position">
          <button aria-current={current === 0 ? "step" : undefined} onClick={() => select(0)}>Start</button>
          {trail.map(item => <button key={item.id} aria-current={item.id === current ? "step" : undefined}
            onClick={() => select(item.id)}>{moveLabel(tree, item.id)}</button>)}
        </nav>
        {!!node.children.length && <div className="continuations actions" role="group" aria-label="Continuations">
          <span>Continue</span>{node.children.map(id => <button key={id} onClick={() => select(id)}>{moveLabel(tree, id)}</button>)}
        </div>}
        {[node.before, node.comment].map((note, i) => note && <p key={i} className="annotation">{note.replace(/\[%[^\]]+\]/g, "").trim()}</p>)}
        {error && <p className="error" role="alert">{error}</p>}
        <section className="engine" aria-label="Stockfish analysis">
          <div className="engine-head actions"><h2>Stockfish Lite</h2>
            <button className="primary" onClick={() => running ? stop() : void analyze()}>{running ? "Stop analysis" : "Analyze"}</button>
          </div>
          {running && !lines.length && <p role="status">Starting analysis…</p>}
          {lines.map(line => <div className="engine-line" key={line.multipv}>
            <strong>{scoreText(line.score)}</strong>
            <div>{pvSan(node.fen, line.pv).slice(0, 8).map((candidate, index) =>
              index === 0 ? <button key={index} onClick={() => play(candidate.uci)}>{candidate.label}</button>
                : <span key={index}>{candidate.label}</span>)}</div>
          </div>)}
        </section>
        <div id="freechess-board-extension" className="actions"/>
        <details>
          <summary>FEN and PGN</summary>
          <label className="fen-label">Current FEN<input value={node.fen} readOnly onFocus={event => event.target.select()}/></label>
          <form className="actions" onSubmit={event => {
            event.preventDefault();
            try { replace(blankGame(fen.trim())); setFen(""); }
            catch { setError("Enter a valid FEN."); }
          }}>
            <label className="sr-only" htmlFor="setup-fen">Starting FEN</label>
            <input id="setup-fen" value={fen} onChange={event => setFen(event.target.value)} placeholder="Paste a FEN" spellCheck={false}/>
            <button disabled={!fen.trim()}>Set position</button>
          </form>
          <div className="actions transfers">
            <label className="upload">Open PGN<input aria-label="Open PGN" type="file" accept=".pgn" onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void load(file);
            }}/></label>
            <button onClick={download}>Download PGN</button>
            <button onClick={() => replace(blankGame())}>New board</button>
          </div>
        </details>
      </section>
    </div>
    <footer><a href="source/chesswizard-board.tar.gz" download>Board source</a><a href="/free/engines/stockfish-source/index.html">Stockfish source</a></footer>
  </main>;
}

createRoot(document.getElementById("root")!).render(<App/>);
