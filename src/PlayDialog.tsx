import { useEffect, useRef, useState } from "react";
import { Board, type BoardStyle } from "./Board";
import { BrowserEngine, ENGINES, engineName, type EngineMode } from "./engine";
import { chessAt, moveLabel, pathTo, serializeGame, type GameTree } from "./model";
import { FigurineMove } from "./FigurineMove";
import { download, errorText } from "./helpers";
import { checkClock, clockValues, displayClock, newPractice, pausePractice, practiceMove, resignPractice, resumePractice, type PracticePlay, type Side } from "./practice-play";

interface Props { tree: GameTree; current: number; mode: EngineMode; skill: number; boardStyle: BoardStyle; databaseName: string; onSave: (tree: GameTree) => Promise<void> }
export function PlayDialog(props: Props) {
  const [source] = useState(() => structuredClone(props.tree));
  const [side, setSide] = useState<Side>(source.nodes[props.current].fen.split(" ")[1] as Side);
  const [mode, setMode] = useState(props.mode), [skill, setSkill] = useState(props.skill);
  const [minutes, setMinutes] = useState("5"), [increment, setIncrement] = useState("3");
  const [timed, setTimed] = useState(true), [initial, setInitial] = useState<PracticePlay | null>(null), [error, setError] = useState("");
  if (initial) return <PlayRound initial={initial} mode={mode} skill={skill} boardStyle={props.boardStyle} databaseName={props.databaseName} onSave={props.onSave} />;
  return <div className="fb-play-dialog">
    <h2>Play against the computer</h2>
    <p>Start from the displayed position. Save the practice as a separate game when you finish.</p>
    <form onSubmit={(event) => {
      event.preventDefault();
      try { setInitial(newPractice(source, props.current, { side, engine: engineName(mode), minutes: timed ? Number(minutes) : 0, increment: timed ? Number(increment) : 0 })); }
      catch (e) { setError(errorText(e)); }
    }}>
      <div className="fb-play-setup">
        <Board fen={source.nodes[props.current].fen} orientation={side === "w" ? "white" : "black"} onMove={() => {}} disabled boardStyle={props.boardStyle} />
        <div className="fb-play-settings">
          <label>Your side<select aria-label="Your side" value={side} onChange={(e) => setSide(e.target.value as Side)}><option value="w">White</option><option value="b">Black</option></select></label>
          <label>Practice engine<select aria-label="Practice engine" value={mode} onChange={(e) => setMode(e.target.value as EngineMode)}>{Object.entries(ENGINES).map(([id, engine]) => <option value={id} key={id}>{engine.name}</option>)}</select></label>
          {ENGINES[mode].skill ? <label>Practice strength<select aria-label="Practice strength" value={skill} onChange={(e) => setSkill(Number(e.target.value))}>{[0, 5, 10, 15, 20].map((n) => <option value={n} key={n}>Skill {n}</option>)}</select></label> : <p>Engine plays at full strength.</p>}
          <label className="fb-check"><input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />Use clocks</label>
          {timed && <>
            <label>Minutes per side<input type="number" min="0.1" max="180" step="0.1" required value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
            <label>Increment (seconds)<input type="number" min="0" max="60" step="1" required value={increment} onChange={(e) => setIncrement(e.target.value)} /></label>
          </>}
          {error && <p role="alert">{error}</p>}
          <button className="primary" type="submit">Start practice</button>
        </div>
      </div>
    </form>
    <p className="fb-muted">Unrated practice. Repetition and fifty-move claims end practice as draws. Clocks start after the engine is loaded.</p>
  </div>;
}

function PlayRound({ initial, mode, skill, boardStyle, databaseName, onSave }: {
  initial: PracticePlay; mode: EngineMode; skill: number; boardStyle: BoardStyle; databaseName: string; onSave: Props["onSave"];
}) {
  const [session, setSession] = useState(initial), sessionRef = useRef(initial);
  const [now, setNow] = useState(() => performance.now()), [busy, setBusy] = useState(""), [error, setError] = useState("");
  const [text, setText] = useState(""), [reset, setReset] = useState(0), [saving, setSaving] = useState(false), [saved, setSaved] = useState("");
  const engine = useRef<BrowserEngine | null>(null), version = useRef(0), live = useRef(true);
  const commit = (value: PracticePlay) => { sessionRef.current = value; setSession(value); setNow(performance.now()); };
  function stopEngine() { version.current++; engine.current?.close(); engine.current = null; setBusy(""); }
  function pause() { stopEngine(); commit(pausePractice(sessionRef.current, performance.now())); }
  async function resume() {
    if (sessionRef.current.phase !== "paused") return;
    stopEngine(); const token = version.current;
    setError(""); setBusy(`Loading ${engineName(mode)}…`);
    const current = new BrowserEngine(mode); engine.current = current;
    try {
      await current.describe();
      if (!live.current || version.current !== token) return;
      setBusy(""); commit(resumePractice(sessionRef.current, performance.now()));
    } catch (e) {
      if (!live.current || version.current !== token) return;
      stopEngine(); setError(errorText(e));
    }
  }
  useEffect(() => {
    live.current = true;
    void resume();
    return () => { live.current = false; version.current++; engine.current?.close(); engine.current = null; };
  }, []);
  useEffect(() => {
    if (session.phase !== "playing") return;
    const timer = setInterval(() => {
      const time = performance.now(), current = sessionRef.current, checked = checkClock(current, time);
      setNow(time);
      if (checked !== current) { stopEngine(); commit(checked); }
    }, 100);
    return () => clearInterval(timer);
  }, [session.phase]);
  useEffect(() => {
    if (session.phase !== "playing" || session.tree.nodes[session.current].fen.split(" ")[1] === session.side) return;
    const current = engine.current;
    if (!current) return;
    const token = version.current;
    let active = true;
    const clocks = clockValues(session, performance.now()), opponent = session.side === "w" ? "b" : "w";
    const budget = clocks ? Math.max(10, Math.min(2500, clocks[opponent] / 30 + session.increment * .6, clocks[opponent] - 100)) : 1000;
    setBusy(`${engineName(mode)} is thinking…`);
    current.play(session.tree, session.current, { time: Math.round(budget), skill, hash: 32 })
      .then((move) => {
        if (!active || version.current !== token) return;
        commit(practiceMove(sessionRef.current, move, performance.now())); setBusy("");
      })
      .catch((e) => {
        if (!active || version.current !== token) return;
        pause(); setError(errorText(e));
      });
    return () => { active = false; };
  }, [session.current, session.phase]);
  const node = session.tree.nodes[session.current], turn = node.fen.split(" ")[1] as Side;
  const clocks = clockValues(session, now), canMove = session.phase === "playing" && turn === session.side && !saving;
  const pgn = serializeGame(session.tree), unchanged = saved === pgn;
  function move(value: string) {
    if (!canMove) return;
    try { commit(practiceMove(sessionRef.current, value, performance.now())); setText(""); setError(""); }
    catch { setError("That move is not legal here. Play on the board or enter SAN such as Nf3."); setReset((n) => n + 1); }
  }
  const clock = (color: Side) => <div className={`fb-play-clock${session.phase === "playing" && turn === color ? " active" : ""}`}>
    <span>{color === "w" ? "White" : "Black"} · {color === session.side ? "You" : engineName(mode)}</span>
    <strong aria-label={`${color === "w" ? "White" : "Black"} clock`}>{clocks ? displayClock(clocks[color]) : "Untimed"}</strong>
  </div>;
  return <div className="fb-play-dialog">
    <h2>Computer practice</h2>
    <div className="fb-training-grid">
      <div>
        {clock(session.side === "w" ? "b" : "w")}
        <Board key={reset} fen={node.fen} lastMove={node.uci} orientation={session.side === "w" ? "white" : "black"} boardStyle={boardStyle} disabled={!canMove} onMove={move} />
        {clock(session.side)}
      </div>
      <div className="fb-play-progress">
        <p role="status">{busy || session.message || `${turn === "w" ? "White" : "Black"} to move${chessAt(session.tree, session.current).isCheck() ? " · check" : ""}`}</p>
        {error && <p role="alert">{error}</p>}
        <form onSubmit={(event) => { event.preventDefault(); move(text); }} className="fb-training-entry">
          <label>Your move<input value={text} disabled={!canMove} onChange={(e) => setText(e.target.value)} placeholder="e.g. Nf3" autoComplete="off" /></label>
          <button disabled={!canMove || !text.trim()} type="submit">Play move</button>
        </form>
        <div className="fb-actions">
          {session.phase !== "finished" && <>
            {session.phase === "playing" || busy ? <button onClick={pause}>Pause game</button> : <button disabled={saving} onClick={() => void resume()}>Resume game</button>}
            <button disabled={saving} onClick={() => { stopEngine(); commit(resignPractice(sessionRef.current, performance.now())); }}>Resign</button>
          </>}
        </div>
        <p className="fb-play-line" aria-label="Practice moves">{pathTo(session.tree, session.current).filter((n) => n.id > session.start).map((n) => <span key={n.id}><FigurineMove san={moveLabel(session.tree, n.id)} />{" "}</span>)}</p>
        <div className="fb-play-save">
          <button disabled={saving || unchanged} onClick={async () => {
            pause(); setSaving(true); setError("");
            const tree = sessionRef.current.tree, snapshot = serializeGame(tree);
            try { await onSave(tree); if (live.current) setSaved(snapshot); }
            catch (e) { if (live.current) setError(errorText(e)); }
            finally { if (live.current) setSaving(false); }
          }}>{saving ? "Saving…" : "Save practice copy"}</button>
          <button onClick={() => { pause(); download(new Blob([serializeGame(sessionRef.current.tree)], { type: "application/x-chess-pgn" }), "freebase-practice.pgn"); }}>Download PGN</button>
          <p className="fb-muted">{unchanged ? `Saved a separate game in ${databaseName}.` : `Save a copy to ${databaseName} before closing. Your original game stays unchanged.`}</p>
        </div>
      </div>
    </div>
  </div>;
}
