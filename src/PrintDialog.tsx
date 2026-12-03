import { useEffect, useMemo, useRef, useState } from "react";
import type { GameTree, Search } from "./model";
import type { GameSort } from "./game-sort";
import type { DatabaseClient } from "./database";
import { download, errorText } from "./helpers";
import { diagramSvg, diagramPng } from "./diagram";
import { printableGame, printableGames, type PrintOptions, type PrintGame } from "./print-game";

export function PrintDialog({ tree, current, orientation, games, title = "Games" }: { tree: GameTree; current: number; orientation: "white" | "black"; games?: PrintGame[]; title?: string }) {
  const [options, setOptions] = useState<PrintOptions>({ variations: true, comments: true, currentDiagram: !games, markedDiagrams: true, orientation });
  const [error, setError] = useState(""), [ready, setReady] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const rendered = useMemo(() => {
    try { return { html: games ? printableGames(games, title, options) : printableGame(tree, current, options), error: "" }; }
    catch (e) { return { html: "", error: errorText(e) }; }
  }, [tree, current, options, games, title]);
  const html = rendered.html;
  const svg = () => diagramSvg(tree.nodes[current].fen, options.orientation, tree.nodes[current].comment);
  const update = (next: Partial<PrintOptions>) => { setReady(false); setOptions((o) => ({ ...o, ...next })); };
  return <div className="fb-print-dialog">
    <h2>{games ? `Print ${games.length} games` : "Print game and diagrams"}</h2>
    {games && <p>Saved games in the selected sort order. Each game starts on a new printed page.</p>}
    <div className="fb-print-options">
      {([['variations', 'Variations'], ['comments', 'Comments and evaluations'], ['currentDiagram', games ? 'Starting positions' : 'Current position'], ['markedDiagrams', 'Marked diagrams']] as const).map(([key, label]) => <label className="fb-check" key={key}><input type="checkbox" checked={options[key]} onChange={(e) => update({ [key]: e.target.checked })}/>{label}</label>)}
      <label>View from <select value={options.orientation} onChange={(e) => update({ orientation: e.target.value as PrintOptions['orientation'] })}><option value="white">White</option><option value="black">Black</option></select></label>
      <label>First moves per game (0 = all)<input type="number" min={0} max={10000} value={options.firstMoves || 0} onChange={(e) => update({ firstMoves: Math.max(0, Math.min(10000, Math.floor(Number(e.target.value) || 0))) })}/></label>
    </div>
    <div className="fb-actions">
      <button className="primary" disabled={!ready || !html} onClick={() => { try { frame.current?.contentWindow?.focus(); frame.current?.contentWindow?.print(); } catch (e) { setError(errorText(e)); } }}>Print / Save as PDF</button>
      <button disabled={!html} onClick={() => download(new Blob([html], { type: "text/html;charset=utf-8" }), games ? "chess-games.html" : "chess-game.html")}>{games ? "Download readable games" : "Download readable game"}</button>
      {!games && <><button onClick={() => download(new Blob([svg()], { type: "image/svg+xml" }), "chess-position.svg")}>Diagram SVG</button>
      <button onClick={() => void diagramPng(svg()).then((blob) => download(blob, "chess-position.png")).catch((e) => setError(errorText(e)))}>Diagram PNG</button></>}
    </div>
    {(error || rendered.error) && <p role="alert">{error || rendered.error}</p>}
    <iframe ref={frame} title="Printable game preview" sandbox="allow-same-origin allow-modals" srcDoc={html} onLoad={() => setReady(true)} />
  </div>;
}

export interface PrintSelection { db: string; search?: Search; sort?: GameSort; ids?: string[]; title: string }
export function PrintCollectionDialog({ database, selection, orientation }: { database: DatabaseClient; selection: PrintSelection; orientation: "white" | "black" }) {
  const [games, setGames] = useState<PrintGame[]>(), [error, setError] = useState(""), [progress, setProgress] = useState("Preparing saved games…"), [retry, setRetry] = useState(0);
  useEffect(() => {
    let closed = false;
    setError(""); setGames(undefined);
    const task = database.request<PrintGame[]>("printGames", selection, (p) => { if (!closed) setProgress(p.message); });
    task.then((result) => { if (!closed) setGames(result); }).catch((e) => { if (!closed) setError(errorText(e)); });
    return () => { closed = true; task.cancel(); };
  }, [database, selection, retry]);
  if (games?.length) return <PrintDialog tree={games[0].tree} current={0} games={games} title={selection.title} orientation={orientation} />;
  return <div><h2>Print saved games</h2>{error ? <><p role="alert">{error}</p><button onClick={() => setRetry((n) => n + 1)}>Retry preparation</button></> : <p role="status">{progress}</p>}<p>Up to 100 games per preview. Close this window to cancel preparation.</p></div>;
}
