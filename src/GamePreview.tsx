import { useEffect, useMemo, useState } from "react";
import { Board, type BoardStyle } from "./Board";
import type { DatabaseClient } from "./database";
import { errorText } from "./helpers";
import { mainline, parseGame, type GameRecord, type GameTree } from "./model";
import { Notation } from "./Notation";
import { chapterName } from "./repertoire-bridge";

export function GamePreview({ client, id, boardStyle, titleFallback, onClose, onOpen }: {
  client: DatabaseClient;
  id: string;
  boardStyle: BoardStyle;
  titleFallback?: string;
  onClose: () => void;
  onOpen: (node: number) => void;
}) {
  const [tree, setTree] = useState<GameTree>();
  const [error, setError] = useState("");
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    let live = true;
    const task = client.request<GameRecord | undefined>("get", { id });
    void task.then(record => {
      if (!live) return;
      if (!record) throw new Error("This game is no longer available.");
      setTree(parseGame(record.pgn));
    }).catch(cause => { if (live) setError(errorText(cause)); });
    return () => { live = false; task.cancel(); };
  }, [client, id]);

  const noMove = () => {};
  const node = tree?.nodes[current];
  const title = tree ? chapterName(tree, titleFallback) : "";
  const description = tree ? [tree.headers.Event === title ? "" : tree.headers.Event, tree.headers.Date, tree.headers.Result]
    .filter(value => value && /[^?.*]/.test(value)).join(" · ") : "";
  const end = useMemo(() => tree ? mainline(tree).at(-1)?.id ?? 0 : 0, [tree]);
  const next = node?.children[0];
  return <aside className="fb-game-preview" aria-label="Game preview">
    <div className="fb-section-head">
      <strong>Game preview</strong>
      <button onClick={onClose} aria-label="Close game preview">×</button>
    </div>
    {node && tree ? <>
      <div className="fb-preview-heading">
        <h2>{title}</h2>
        {description && <small>{description}</small>}
      </div>
      <Board fen={node.fen} orientation="white" lastMove={node.uci} comment={node.comment} boardStyle={boardStyle} onMove={noMove} disabled />
      <div className="fb-navigation" aria-label="Preview replay">
        <button aria-label="Preview starting position" onClick={() => setCurrent(0)} disabled={!current}>⇤</button>
        <button aria-label="Previous move in preview" onClick={() => setCurrent(node.parent ?? 0)} disabled={node.parent === null}>←</button>
        <button aria-label="Next move in preview" onClick={() => setCurrent(next ?? current)} disabled={next === undefined}>→</button>
        <button aria-label="Preview last move" onClick={() => setCurrent(end)} disabled={end === current}>⇥</button>
      </div>
      <Notation tree={tree} current={current} orientation="white" onSelect={setCurrent}/>
      <button className="primary fb-preview-open" onClick={() => onOpen(current)}>Open on board</button>
    </> : <p className="fb-empty" role={error ? "alert" : "status"}>{error || "Loading game…"}</p>}
  </aside>;
}
