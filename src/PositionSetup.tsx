import { createElement, useState } from "react";
import { Chess, validateFen } from "chess.js";
import { START } from "./model";

const roles: Record<string, string> = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const pieces = "KQRBNPkqrbnp".split("");
const label = (piece: string) => `${piece === piece.toUpperCase() ? "White" : "Black"} ${roles[piece.toLowerCase()]}`;
function placement(fen: string) {
  const squares: string[] = [];
  for (const char of fen.split(" ")[0]) {
    if (/[1-8]/.test(char)) squares.push(...Array(Number(char)).fill(""));
    else if (pieces.includes(char)) squares.push(char);
  }
  return squares.length === 64 ? squares : Array(64).fill("");
}
function rankText(squares: string[]) {
  return Array.from({ length: 8 }, (_, rank) => squares.slice(rank * 8, rank * 8 + 8)
    .map((p) => p || "1").join("").replace(/1+/g, (s) => String(s.length))).join("/");
}
function sprite(piece: string) {
  return piece ? createElement("piece", { className: `${roles[piece.toLowerCase()]} ${piece === piece.toUpperCase() ? "white" : "black"}`, "aria-hidden": true }) : null;
}

/** A temporary, potentially incomplete board; validate only when applying it. */
export function PositionSetup({ fen, onApply, onCancel }: { fen: string; onApply: (fen: string) => void; onCancel: () => void }) {
  const [squares, setSquares] = useState(() => placement(fen));
  const [fields, setFields] = useState(() => fen.split(" ").slice(1));
  const [selected, setSelected] = useState("K"), [flipped, setFlipped] = useState(false);
  const [text, setText] = useState(fen), [error, setError] = useState("");
  const candidate = [rankText(squares), ...fields].join(" ");
  const field = (index: number, value: string) => { setFields((a) => a.map((v, i) => i === index ? value : v)); setError(""); };
  const loadFen = (value: string) => {
    const result = validateFen(value.trim());
    if (!result.ok) { setError(result.error || "Invalid FEN"); return; }
    setSquares(placement(value.trim())); setFields(value.trim().split(/\s+/).slice(1)); setError("");
  };
  function apply() {
    const validation = validateFen(candidate);
    if (!validation.ok) { setError(validation.error || "Invalid position"); return; }
    const board = new Chess(candidate), parts = candidate.split(" ");
    const kings = board.board().flat().filter((p) => p?.type === "k");
    const locations = kings.map((p) => p!.square);
    if (locations.length === 2 && Math.abs(locations[0].charCodeAt(0) - locations[1].charCodeAt(0)) <= 1 && Math.abs(Number(locations[0][1]) - Number(locations[1][1])) <= 1) {
      setError("The kings cannot be on adjacent squares."); return;
    }
    // A setup may give check, but the side that just moved cannot have left its king attacked.
    const other = new Chess([parts[0], parts[1] === "w" ? "b" : "w", parts[2], "-", parts[4], parts[5]].join(" "));
    if (other.isCheck()) { setError("The side that just moved is in check. Change the side to move or the position."); return; }
    for (const [right, king, rook] of [["K", "e1", "h1"], ["Q", "e1", "a1"], ["k", "e8", "h8"], ["q", "e8", "a8"]]) {
      if (!fields[1].includes(right)) continue;
      const color = right === right.toUpperCase() ? "w" : "b";
      const k = board.get(king as "e1"), r = board.get(rook as "h1");
      if (k?.type !== "k" || k.color !== color || r?.type !== "r" || r.color !== color) {
        setError("Castling rights require the king and rook on their original squares."); return;
      }
    }
    onApply(candidate);
  }
  return <>
    <h2>Set a position</h2>
    <p>Choose a piece, then click squares to place it. Click the same piece again to remove it.</p>
    <div className="fb-setup">
      <div className="cg-wrap fb-setup-grid" role="group" aria-label="Position setup board">
        {Array.from({ length: 64 }, (_, i) => {
          const index = flipped ? 63 - i : i, piece = squares[index];
          const square = String.fromCharCode(97 + index % 8) + (8 - Math.floor(index / 8));
          return <button key={square} className={(Math.floor(index / 8) + index % 8) % 2 ? "dark" : "light"}
            aria-label={`${square}: ${piece ? label(piece) : "empty"}`}
            onClick={() => { setSquares((s) => s.map((v, n) => n === index ? (v === selected ? "" : selected) : v)); setError(""); }}>
            {sprite(piece)}
          </button>;
        })}
      </div>
      <div className="fb-setup-options">
        <div className="cg-wrap fb-piece-palette" role="group" aria-label="Pieces">
          {pieces.map((p) => <button key={p} aria-label={`Place ${label(p)}`} aria-pressed={selected === p} onClick={() => setSelected(p)}>{sprite(p)}</button>)}
        </div>
        <button aria-pressed={selected === ""} onClick={() => setSelected("")}>Erase piece</button>
        <label>Side to move<select value={fields[0]} onChange={(e) => field(0, e.target.value)}><option value="w">White</option><option value="b">Black</option></select></label>
        <fieldset><legend>Castling rights</legend>{["K", "Q", "k", "q"].map((right, i) => <label key={right}><input type="checkbox" checked={fields[1].includes(right)} onChange={(e) => {
          field(1, "KQkq".split("").filter((r) => r === right ? e.target.checked : fields[1].includes(r)).join("") || "-");
        }} />{i < 2 ? "White" : "Black"} {i % 2 ? "O-O-O" : "O-O"}</label>)}</fieldset>
        <label>En passant target<input value={fields[2]} placeholder="-" maxLength={2} onChange={(e) => field(2, e.target.value || "-")} /></label>
        <label>Move number<input type="number" min="1" value={fields[4]} onChange={(e) => field(4, e.target.value)} /></label>
        <label>Halfmove clock<input type="number" min="0" value={fields[3]} onChange={(e) => field(3, e.target.value)} /></label>
      </div>
    </div>
    <div className="fb-actions"><button onClick={() => { setSquares(Array(64).fill("")); setFields(["w", "-", "-", "0", "1"]); setError(""); }}>Clear board</button><button onClick={() => loadFen(START)}>Starting position</button><button onClick={() => loadFen(fen)}>Displayed position</button><button onClick={() => setFlipped(!flipped)}>Flip setup board</button></div>
    <details><summary>Paste FEN</summary><label>FEN<textarea value={text} onChange={(e) => setText(e.target.value)} /></label><button onClick={() => loadFen(text)}>Load FEN</button></details>
    <p className="fb-muted fb-setup-fen">{candidate}</p>
    {error && <p role="alert">{error}</p>}
    <div className="fb-actions"><button onClick={onCancel}>Cancel</button><button className="primary" onClick={apply}>Apply position</button></div>
  </>;
}
