import { useEffect, useRef, useState } from "react";
import { type GameTree, glyph, moveLabel, pathTo } from "./model";
import { hasDiagram, prose } from "./annotations";
import { diagramUrl } from "./diagram";
import { FigurineMove } from "./FigurineMove";
import { EngineMove } from "./EngineMove";
export function Notation({
  tree,
  current,
  onSelect,
  orientation = "white",
}: {
  tree: GameTree;
  current: number;
  onSelect: (id: number) => void;
  orientation?: "white" | "black";
}) {
  const host = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(() => {
    try { return localStorage.getItem("freebase.notationColumns") === "true"; } catch { return false; }
  });
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const route = (id: number) => pathTo(tree, id).map((n) => n.uci).join(" ");
  const selected = route(current);
  const allBranches = tree.nodes.flatMap((n) => n.children.slice(1));
  const [showDiagrams, setShowDiagrams] = useState(true);
  const diagram = (id: number) => showDiagrams && hasDiagram(tree.nodes[id].comment) && <span className="fb-inline-diagram"><button onClick={() => onSelect(id)} aria-label={`Replay diagram ${id ? moveLabel(tree, id) : "starting position"}`}><img loading="lazy" src={diagramUrl(tree.nodes[id].fen, "white", tree.nodes[id].comment)} alt={id ? `Position after ${moveLabel(tree, id)}` : "Starting position"}/></button></span>;
  const toggle = (id: number) => setCollapsed((previous) => {
    const next = new Set(previous), key = route(id);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  useEffect(() => {
    const container = host.current;
    if (!container) return;
    if (current === 0) {
      container.scrollTop = 0;
      return;
    }
    const move = container.querySelector('[aria-current="step"]');
    if (!move) return;
    const bounds = container.getBoundingClientRect(),
      selected = move.getBoundingClientRect();
    // Only scroll the notation itself during replay, not the entire workspace.
    if (selected.top < bounds.top)
      container.scrollTop += selected.top - bounds.top;
    else if (selected.bottom > bounds.bottom)
      container.scrollTop += selected.bottom - bounds.bottom;
  }, [tree, current]);
  const renderLine = (start: number, depth = 0): React.ReactNode => {
    if (depth > 30)
      return (
        <span className="fb-muted">
          Deep variation: select it on the board to explore.
        </span>
      );
    const parts: React.ReactNode[] = [];
    let id = start;
    let numberBlackMove = true;
    while (true) {
      const n = tree.nodes[id];
      const whiteToMove = tree.nodes[n.parent!].fen.split(" ")[1] === "w";
      const label = whiteToMove || numberBlackMove || n.before.trim()
        ? moveLabel(tree, id).replace("…", "...")
        : n.san;
      const comment = prose(n.comment);
      parts.push(
        <span key={id} className="fb-move-wrap" data-turn={whiteToMove ? "w" : "b"}>
          {n.before && <span className="fb-comment">{n.before}</span>}
          <EngineMove
            className={`fb-move ${id === current ? "current" : ""}`}
            current={id === current}
            move={{ label: label + n.nags.map(glyph).join(""), fen: n.fen, uci: n.uci }}
            orientation={orientation}
            nodeId={id}
            onClick={() => onSelect(n.id)}
          />
          {comment && <span className="fb-comment">{comment}</span>}
          {diagram(id)}
          {" "}
        </span>,
      );
      const siblings = tree.nodes[n.parent!].children;
      // Black needs a number at a line's start or when prose/a variation has
      // interrupted the pair; otherwise read naturally as "1. e4 e5".
      numberBlackMove = !!comment || (showDiagrams && hasDiagram(n.comment)) || (siblings[0] === id && siblings.length > 1);
      if (siblings[0] === id)
        for (const alt of siblings.slice(1))
          parts.push(
            <span className="fb-variation" key={"v" + alt}>
              <button className="fb-fold" aria-label={`Toggle variation ${moveLabel(tree, alt)}`} aria-expanded={!collapsed.has(route(alt)) || selected.startsWith(route(alt))} onClick={() => toggle(alt)}>
                {collapsed.has(route(alt)) && !selected.startsWith(route(alt)) ? "▸" : "▾"}
              </button>
              {collapsed.has(route(alt)) && !selected.startsWith(route(alt))
                ? <button className="fb-folded-line" onClick={() => toggle(alt)}><FigurineMove san={moveLabel(tree, alt)} /> …</button>
                : <> ( {renderLine(alt, depth + 1)} ) </>}
            </span>,
          );
      if (!n.children.length) break;
      id = n.children[0];
    }
    return parts;
  };
  return (
    <div className="fb-notation" ref={host} aria-label="Game notation">
      <div className="fb-notation-options">
        <button aria-pressed={columns} onClick={() => {
          setColumns(!columns);
          try { localStorage.setItem("freebase.notationColumns", String(!columns)); } catch { /* Optional preference. */ }
        }}>Columns</button>
        {allBranches.length > 0 && <>
          <button onClick={() => setCollapsed(new Set(allBranches.map(route)))}>Hide variations</button>
          <button onClick={() => setCollapsed(new Set())}>Show variations</button>
        </>}
      </div>
      {tree.nodes.some((n) => hasDiagram(n.comment)) && <button className="fb-fold" onClick={() => setShowDiagrams((v) => !v)}>{showDiagrams ? "Hide diagrams" : "Show diagrams"}</button>}
      {diagram(0)}
      {prose(tree.nodes[0].comment) && (
        <p className="fb-comment">{prose(tree.nodes[0].comment)}</p>
      )}
      <div className={`fb-notation-content${columns ? " is-columns" : ""}`}>
      {tree.nodes[0].children.length ? (
        renderLine(tree.nodes[0].children[0])
      ) : (
        <p className="fb-empty">
          Play a move on the board, open a game, or paste a PGN.
        </p>
      )}
      </div>
      <span className="fb-result">{tree.headers.Result}</span>
    </div>
  );
}
