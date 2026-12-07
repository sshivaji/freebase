import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Chess } from "chess.js";
import { Chessground } from "chessground";
import type { Api } from "chessground/api";
import type { Key } from "chessground/types";
import { FigurineMove } from "./FigurineMove";
import { BoardThemeContext } from "./board-theme";

type PreviewMove = { label: string; fen: string; uci: string };

function PositionPreview({ move, orientation, anchor, id, onEnter, onLeave, onDismiss }: {
  move: PreviewMove; orientation: "white" | "black"; anchor: HTMLButtonElement;
  id: string; onEnter: () => void; onLeave: () => void; onDismiss: () => void;
}) {
  const theme = useContext(BoardThemeContext);
  const popup = useRef<HTMLDivElement>(null), board = useRef<HTMLDivElement>(null), api = useRef<Api>();
  const [location, setLocation] = useState<{ left: number; top: number }>();
  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect(), box = popup.current!.getBoundingClientRect();
    const gap = 10, margin = 8;
    const below = rect.bottom + gap;
    setLocation({
      left: Math.max(margin, Math.min(rect.left + rect.width / 2 - box.width / 2, window.innerWidth - box.width - margin)),
      top: Math.max(margin, Math.min(below + box.height <= window.innerHeight - margin ? below : rect.top - gap - box.height,
        window.innerHeight - box.height - margin)),
    });
  }, [anchor, move.label, move.fen]);
  useEffect(() => {
    api.current = Chessground(board.current!, {
      coordinates: false, viewOnly: true, animation: { enabled: false },
      drawable: { enabled: false, visible: false },
      draggable: { enabled: false }, selectable: { enabled: false },
      highlight: { lastMove: true, check: true },
    });
    return () => api.current?.destroy();
  }, []);
  useEffect(() => {
    const position = new Chess(move.fen), turn = position.turn() === "w" ? "white" : "black";
    api.current?.set({
      fen: move.fen, orientation, turnColor: turn, check: position.isCheck() ? turn : false,
      lastMove: /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move.uci) && move.uci.slice(0, 2) !== move.uci.slice(2, 4) ? [move.uci.slice(0, 2) as Key, move.uci.slice(2, 4) as Key] : undefined,
    });
  }, [move.fen, move.uci, orientation]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onDismiss(); };
    const outside = (event: PointerEvent) => {
      if (!anchor.contains(event.target as Node) && !popup.current?.contains(event.target as Node)) onDismiss();
    };
    window.addEventListener("keydown", escape);
    window.addEventListener("pointerdown", outside);
    // Dismiss rather than leaving a diagram detached from a scrolled move.
    window.addEventListener("scroll", onDismiss, true);
    window.addEventListener("resize", onDismiss);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", onDismiss, true);
      window.removeEventListener("resize", onDismiss);
    };
  }, [anchor, onDismiss]);
  const turnLabel = move.fen.split(" ")[1] === "w" ? "White to move" : "Black to move";
  return createPortal(
    <div ref={popup} id={id} role="tooltip" className={`fb-engine-preview${theme?.customPieces ? " fb-custom-pieces" : ""}`} data-fen={move.fen}
      style={{ ...theme?.style, ...location, visibility: location ? "visible" : "hidden" }}
      onPointerEnter={onEnter} onPointerLeave={onLeave}>
      <div ref={board} className="fb-preview-board" role="img" aria-label={`Position after ${move.label}. ${turnLabel}`} />
      <div className="fb-preview-caption"><span>After <FigurineMove san={move.label} /></span><small>{turnLabel}</small></div>
    </div>, document.body,
  );
}

export function EngineMove({ move, orientation, onClick, className, current, nodeId }: {
  move: PreviewMove; orientation: "white" | "black"; onClick: () => void;
  className?: string; current?: boolean; nodeId?: number;
}) {
  const anchor = useRef<HTMLButtonElement>(null), timer = useRef<ReturnType<typeof setTimeout>>();
  const [open, setOpen] = useState(false), id = useId();
  const clear = () => { clearTimeout(timer.current); timer.current = undefined; };
  const dismiss = () => { clear(); setOpen(false); };
  const leave = () => { clear(); timer.current = setTimeout(() => setOpen(false), 120); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { clear(); setOpen(false); }, [current]);
  return <>
    <button ref={anchor} className={className} data-node={nodeId} aria-current={current ? "step" : undefined} aria-label={move.label} aria-describedby={open ? id : undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === "touch") return;
        clear(); timer.current = setTimeout(() => setOpen(true), 180);
      }}
      onPointerLeave={leave}
      onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) { clear(); setOpen(true); } }}
      onBlur={dismiss}
      onClick={() => { dismiss(); onClick(); }}>
      <FigurineMove san={move.label} />
    </button>
    {open && anchor.current && <PositionPreview move={move} orientation={orientation} anchor={anchor.current} id={id}
      onEnter={clear} onLeave={leave} onDismiss={dismiss} />}
  </>;
}

/** A book/reference move has a parent FEN instead of a precomputed child. */
export function CandidateMove({ fen, uci, san, orientation, onClick }: {
  fen: string; uci: string; san: string; orientation: "white" | "black"; onClick: () => void;
}) {
  let after: string;
  try {
    const board = new Chess(fen);
    board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    after = board.fen();
  } catch { return <button disabled aria-label={san}><FigurineMove san={san} /></button>; }
  return <EngineMove move={{ label: san, uci, fen: after }} orientation={orientation} onClick={onClick} />;
}
