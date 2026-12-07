import { useContext, useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessground } from "chessground";
import type { Api } from "chessground/api";
import { drawings } from "./annotations";
import { BoardThemeContext } from "./board-theme";
import type { DrawShape } from "chessground/draw";
import type { Key } from "chessground/types";
import "chessground/assets/chessground.base.css";
import "chessground/assets/chessground.cburnett.css";
import "./board-3d.css";

export type BoardStyle = "2d" | "3d";

export function Board({
  fen,
  orientation,
  lastMove,
  onMove,
  disabled = false,
  boardStyle = "2d",
  comment = "",
  onDraw,
}: {
  fen: string;
  orientation: "white" | "black";
  lastMove?: string;
  onMove: (uci: string) => void;
  disabled?: boolean;
  boardStyle?: BoardStyle;
  comment?: string;
  onDraw?: (shapes: DrawShape[]) => void;
}) {
  const theme = useContext(BoardThemeContext);
  const activeTheme = boardStyle === "2d" ? theme : undefined;
  const coordinates = !!activeTheme?.coordinates;
  const host = useRef<HTMLDivElement>(null),
    api = useRef<Api>(),
    moveRef = useRef(onMove),
    drawRef = useRef(onDraw);
  const [promotion, setPromotion] = useState<{
    from: string;
    to: string;
  } | null>(null);
  moveRef.current = onMove;
  drawRef.current = onDraw;
  useEffect(() => {
    if (host.current)
      api.current = Chessground(host.current, {
        fen,
        orientation,
        coordinates,
        animation: { enabled: true, duration: 120 },
        drawable: { enabled: true, eraseOnClick: false, onChange: (shapes) => drawRef.current?.(shapes) },
        highlight: { lastMove: true, check: true },
      });
    return () => api.current?.destroy();
  }, []);
  useEffect(() => {
    api.current?.set({ addPieceZIndex: boardStyle === "3d", coordinates });
    // Rebuild layering and board bounds without resetting the position or drawings.
    api.current?.redrawAll();
  }, [boardStyle, coordinates]);
  useEffect(() => {
    const c = new Chess(fen);
    const dests = new Map<Key, Key[]>();
    for (const m of c.moves({ verbose: true })) {
      const a = dests.get(m.from as Key) || [];
      a.push(m.to as Key);
      dests.set(m.from as Key, a);
    }
    const turn = c.turn() === "w" ? "white" : "black";
    const after = (from: Key, to: Key) => {
      const candidates = c
        .moves({ verbose: true })
        .filter((m) => m.from === from && m.to === to);
      if (candidates.some((m) => m.promotion)) setPromotion({ from, to });
      else moveRef.current(from + to);
    };
    api.current?.set({
      fen,
      orientation,
      turnColor: turn,
      check: c.isCheck() ? turn : false,
      lastMove:
        lastMove && lastMove.slice(0, 2) !== lastMove.slice(2, 4)
          ? [lastMove.slice(0, 2) as Key, lastMove.slice(2, 4) as Key]
          : undefined,
      movable: {
        free: false,
        color: disabled ? undefined : turn,
        dests: disabled ? new Map() : dests,
        events: { after },
      },
      draggable: { enabled: !disabled },
      selectable: { enabled: !disabled },
    });
    setPromotion(null);
  }, [fen, orientation, lastMove, disabled]);
  useEffect(() => { api.current?.setShapes(drawings(comment)); }, [fen, comment, orientation, disabled]);
  return (
    <div className={[
      "fb-board-shell", boardStyle === "3d" && "fb-board-3d", activeTheme?.framed && "fb-board-framed",
      coordinates && "fb-board-coordinates", activeTheme?.customPieces && "fb-custom-pieces",
    ].filter(Boolean).join(" ")} style={activeTheme?.style}>
      <div
        ref={host}
        className="fb-board"
        // A status message can move the board without resizing it. Refresh the
        // hit area before Chessground handles the click or touch.
        onMouseDownCapture={() => api.current?.state.dom.bounds.clear()}
        onTouchStartCapture={() => api.current?.state.dom.bounds.clear()}
        aria-label={`Chessboard, ${new Chess(fen).turn() === "w" ? "White" : "Black"} to move`}
      />
      {promotion && (
        <div
          className="fb-promotion"
          role="dialog"
          aria-label="Choose promotion"
        >
          <strong>Promote to</strong>
          {[
            ["q", "Queen"],
            ["r", "Rook"],
            ["b", "Bishop"],
            ["n", "Knight"],
          ].map(([p, label]) => (
            <button
              key={p}
              onClick={() => {
                moveRef.current(promotion.from + promotion.to + p);
                setPromotion(null);
              }}
            >
              {label}
            </button>
          ))}
          <button
            onClick={() => {
              api.current?.set({ fen });
              setPromotion(null);
            }}
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
