import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Board, type BoardStyle } from "./Board";
import { BrowserEngine, ENGINES, engineName, scoreText, type EngineLine, type EngineMode } from "./engine";
import { FigurineMove } from "./FigurineMove";
import { prose } from "./annotations";
import { moveLabel, playMove, type GameTree } from "./model";
import { nextTrainingTurn, trainingQuestions, trainingRoute, type TrainingSide } from "./training";

interface Props { tree: GameTree; current: number; preferred: Record<number, number>; orientation: "white" | "black"; boardStyle: BoardStyle }
export function TrainingDialog(props: Props) {
  // Training is a private snapshot: attempts never alter the source game.
  const [source] = useState(() => structuredClone(props.tree));
  const [side, setSide] = useState<TrainingSide>(source.nodes[props.current].fen.split(" ")[1] as TrainingSide);
  const [start, setStart] = useState(props.current), [restart, setRestart] = useState(0);
  const [mode, setMode] = useState<EngineMode>("lite");
  const route = useMemo(() => trainingRoute(source, start, props.preferred), [source, start, props.preferred]);
  return <div className="fb-training">
    <h2>Practice this game</h2>
    <p>Find the next move in the saved line. Your selected variation is used; the continuation stays hidden until you answer.</p>
    <div className="fb-training-options">
      <label>Practice side<select aria-label="Practice side" value={side} onChange={(e) => setSide(e.target.value as TrainingSide)}>
        <option value="w">White</option><option value="b">Black</option><option value="both">Both sides</option>
      </select></label>
      <label>Start from<select aria-label="Training start" value={start === 0 ? "root" : "current"} onChange={(e) => setStart(e.target.value === "root" ? 0 : props.current)}>
        <option value="root">Game start</option><option value="current" disabled={!props.current}>Current position</option>
      </select></label>
      <button onClick={() => setRestart((n) => n + 1)}>Restart practice</button>
    </div>
    <PracticeRound key={`${side}:${start}:${restart}`} tree={source} route={route} side={side} orientation={props.orientation} boardStyle={props.boardStyle} mode={mode} setMode={setMode} />
  </div>;
}

function PracticeRound({ tree, route, side, orientation, boardStyle, mode, setMode }: {
  tree: GameTree; route: number[]; side: TrainingSide; orientation: Props["orientation"]; boardStyle: BoardStyle;
  mode: EngineMode; setMode: (mode: EngineMode) => void;
}) {
  const [index, setIndex] = useState(() => nextTrainingTurn(tree, route, 0, side));
  const [resolved, setResolved] = useState(false), [tries, setTries] = useState(0), [assisted, setAssisted] = useState(false);
  const [score, setScore] = useState({ completed: 0, first: 0, matched: 0, revealed: 0 });
  const [guess, setGuess] = useState<{ uci: string; san: string } | null>(null), [text, setText] = useState("");
  const [message, setMessage] = useState(""), [hint, setHint] = useState(""), [error, setError] = useState("");
  const [reset, setReset] = useState(0), [busy, setBusy] = useState("");
  const [checks, setChecks] = useState<{ label: string; line: EngineLine }[]>([]), [checkedEngine, setCheckedEngine] = useState("");
  const engineRef = useRef<BrowserEngine | null>(null), checkVersion = useRef(0);
  const total = trainingQuestions(tree, route, side), ended = index >= route.length - 1;
  const node = tree.nodes[route[Math.min(index, route.length - 1)]], expected = tree.nodes[route[index + 1]];
  const stopCheck = () => { checkVersion.current++; engineRef.current?.close(); engineRef.current = null; setBusy(""); };
  useEffect(() => () => { checkVersion.current++; engineRef.current?.close(); }, []);
  function resolve(match: boolean) {
    stopCheck(); setResolved(true); setReset((n) => n + 1); setError("");
    setScore((s) => ({ completed: s.completed + 1, matched: s.matched + Number(match), revealed: s.revealed + Number(!match), first: s.first + Number(match && tries === 0 && !assisted) }));
    setMessage(match ? "You found the saved move." : "Saved move revealed. Try the next decision when ready.");
  }
  function submit(value: string) {
    if (ended || resolved || busy) return;
    try {
      const board = new Chess(node.fen), move = board.move(value.trim());
      if (!move) throw new Error("Enter a legal move, such as Nf3 or g1f3.");
      const uci = move.from + move.to + (move.promotion || "");
      setText(""); setError(""); setChecks([]); setCheckedEngine("");
      if (uci === expected.uci) { setGuess({ uci, san: move.san }); resolve(true); }
      else {
        setGuess({ uci, san: move.san }); setTries((n) => n + 1); setReset((n) => n + 1);
        setMessage("This differs from the saved line. It may still be a good move: try again, or compare it with the engine.");
      }
    } catch { setError("That move is not legal here. Enter SAN such as Nf3, or coordinates such as g1f3."); setReset((n) => n + 1); }
  }
  async function checkMove() {
    if (!guess || ended || busy) return;
    setAssisted(true); setChecks([]); setError(""); setCheckedEngine(engineName(mode));
    const version = ++checkVersion.current;
    let engine: BrowserEngine | undefined;
    try {
      engine = new BrowserEngine(mode); engineRef.current = engine;
      const attempted = structuredClone(tree), attemptedId = playMove(attempted, node.id, guess.uci);
      const jobs = [
        { label: "Before the move", tree, id: node.id },
        { label: `After your ${guess.san}`, tree: attempted, id: attemptedId },
        { label: `After the saved ${expected.san}`, tree, id: expected.id },
      ];
      for (const job of jobs) {
        setBusy(`${engineName(mode)} · ${job.label.toLowerCase()}…`);
        const line = (await engine.search(job.tree, job.id, { depth: 16, time: 1000, lines: 1, hash: 32 }))[0];
        if (version !== checkVersion.current) return;
        if (!line) throw new Error("The engine did not return an evaluation. Retry the check.");
        setChecks((all) => [...all, { label: job.label, line }]);
      }
    } catch (e) { if (version === checkVersion.current) setError(e instanceof Error ? e.message : String(e)); }
    finally { engine?.close(); if (version === checkVersion.current) { engineRef.current = null; setBusy(""); } }
  }
  function next() {
    stopCheck(); setIndex(nextTrainingTurn(tree, route, index + 1, side));
    setResolved(false); setTries(0); setAssisted(false); setGuess(null); setText(""); setMessage(""); setHint(""); setError(""); setChecks([]); setReset((n) => n + 1);
  }
  return <div className="fb-training-grid">
    <div>
      <Board key={`${index}:${reset}`} fen={resolved ? expected.fen : node.fen} orientation={side === "both" ? orientation : side === "w" ? "white" : "black"}
        lastMove={resolved ? expected.uci : node.uci} onMove={submit} disabled={ended || resolved || !!busy} boardStyle={boardStyle} />
      <p className="fb-muted">{resolved ? <FigurineMove san={moveLabel(tree, expected.id)} /> : `${node.fen.split(" ")[1] === "w" ? "White" : "Black"} to move · move ${node.fen.split(" ")[5]}`}</p>
    </div>
    <div className="fb-training-question">
      <p className="fb-training-score">{score.completed} of {total} decisions · {score.first} on the first try · {score.revealed} revealed</p>
      {ended ? <>
        <h3>{total ? "Practice complete" : "No continuation to practice"}</h3>
        <p>{total ? `You recalled ${score.matched} of ${total} saved moves. Restart for another try, or close to review the game.` : "Choose an earlier position or a game with moves. Practice stops before a hypothetical null move."}</p>
      </> : <>
        <h3>{resolved ? "Review this decision" : "What would you play?"}</h3>
        {!resolved && <form onSubmit={(e) => { e.preventDefault(); submit(text); }} className="fb-training-entry">
          <label>Your move<input aria-label="Your move" value={text} disabled={!!busy} onChange={(e) => setText(e.target.value)} placeholder="Play on the board, or type Nf3" autoComplete="off" autoFocus /></label>
          <button type="submit" disabled={!!busy || !text.trim()}>Try move</button>
        </form>}
        {guess && !resolved && <p>Your attempt: <FigurineMove san={guess.san} /></p>}
        <p role="status">{message}</p>
        {hint && <p className="fb-training-hint">{hint}</p>}
        {error && <p role="alert">{error}</p>}
        {resolved ? <>
          <p>Saved move: <strong><FigurineMove san={moveLabel(tree, expected.id)} /></strong></p>
          {prose(expected.comment) && <p className="fb-training-hint">{prose(expected.comment)}</p>}
          <button className="primary" onClick={next}>Next decision →</button>
        </> : <div className="fb-actions">
          <button disabled={!!busy} onClick={() => {
            const piece = new Chess(node.fen).get(expected.uci.slice(0, 2) as import("chess.js").Square);
            const names = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
            setHint(`The saved move uses the ${names[piece!.type]} on ${expected.uci.slice(0, 2)}.`); setAssisted(true);
          }}>Hint</button>
          <button onClick={() => resolve(false)}>Reveal / skip</button>
        </div>}
        {guess && <div className="fb-training-engine">
          <label>Check engine<select aria-label="Training engine" value={mode} disabled={!!busy} onChange={(e) => setMode(e.target.value as EngineMode)}>
            {Object.entries(ENGINES).map(([id, engine]) => <option key={id} value={id}>{engine.name}</option>)}
          </select></label>
          {busy ? <button onClick={stopCheck}>Stop check</button> : <button onClick={checkMove}>Check my move</button>}
          <p role="status">{busy}</p>
          {!!checks.length && <>
            <strong>{checkedEngine} · + White / − Black</strong>
            <table aria-label="Training evaluations"><tbody>{checks.map(({ label, line }) => <tr key={label}>
              <th scope="row">{label}</th><td>{scoreText(line.score)}{line.bound ? ` (${line.bound})` : ""}</td><td>depth {line.depth}</td>
            </tr>)}</tbody></table>
            <p className="fb-muted">Up to one second per position. These are finite searches; close scores can change with more analysis. Checking counts as a hint.</p>
          </>}
        </div>}
      </>}
      <p className="fb-muted">The score measures recall of this line, not playing strength. Your attempts never change the saved game.</p>
    </div>
  </div>;
}
