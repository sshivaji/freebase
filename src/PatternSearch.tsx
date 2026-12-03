import { createElement, useState } from "react";
import { boardMaterial, boardPatterns, parseScoutQuery, scoutPresets, type ScoutCondition } from "./scout-query";

const pieceRoles: Record<string, string> = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };

export function PatternSearch({ fen, value, onApply, onCancel }: { fen: string; value?: string; onApply: (query: string) => void; onCancel: () => void }) {
  const [mode, setMode] = useState(value ? "advanced" : "builder");
  const [pattern, setPattern] = useState(""), [empty, setEmpty] = useState(""), [material, setMaterial] = useState("");
  const [whiteMove, setWhiteMove] = useState(""), [blackMove, setBlackMove] = useState(""), [stm, setStm] = useState("");
  const [text, setText] = useState(value ? JSON.stringify(JSON.parse(value), null, 2) : JSON.stringify(scoutPresets[0].query, null, 2));
  const [error, setError] = useState("");
  const currentPieces = boardPatterns(fen);
  function built() {
    const q: ScoutCondition = {};
    if (pattern.trim()) q.pattern = pattern.trim().split(/\s+/);
    if (empty.trim()) q.empty = empty.trim().split(/\s+/);
    if (material.trim()) q.material = material.trim();
    if (whiteMove.trim()) q["white-move"] = whiteMove.trim().split(/\s+/);
    if (blackMove.trim()) q["black-move"] = blackMove.trim().split(/\s+/);
    if (stm) q.stm = stm;
    return JSON.stringify(q);
  }
  return <form className="fb-pattern-search" onSubmit={(e) => {
    e.preventDefault();
    try { onApply(JSON.stringify(parseScoutQuery(mode === "builder" ? built() : text))); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }}>
    <h2>Find chess patterns</h2>
    <p>Search positions anywhere in the main line. Clicking a result opens the matching position. Your player, date and other filters still apply.</p>
    <div className="fb-pattern-modes" role="group" aria-label="Pattern input mode">
      <button type="button" aria-pressed={mode === "builder"} onClick={() => { setMode("builder"); setError(""); }}>Build a pattern</button>
      <button type="button" aria-pressed={mode === "advanced"} onClick={() => { if (mode === "builder" && built() !== "{}") setText(JSON.stringify(JSON.parse(built()), null, 2)); setMode("advanced"); setError(""); }}>Sequence / advanced</button>
    </div>
    {mode === "builder" ? <>
      <label>Required pieces<input autoFocus value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="Nd5 pf6 · separate patterns with spaces" /></label>
      <small>Uppercase = White, lowercase = Black. Nd5 = White knight on d5; N[c-e4-6] = a White knight in that area. All requirements must hold together.</small>
      <details className="fb-pattern-pieces"><summary>Choose pieces from the current board</summary>
        {(["White", "Black"] as const).map((color) => <div className="fb-pattern-piece-group" key={color} role="group" aria-label={`${color} pieces`}>
          <strong>{color}</strong>
          <div className="cg-wrap fb-pattern-chips">{currentPieces.filter((piece) => (piece[0] === piece[0].toUpperCase()) === (color === "White")).map((piece) => {
            const parts = pattern.trim().split(/\s+/).filter(Boolean), selected = parts.includes(piece);
            const role = pieceRoles[piece[0].toLowerCase()], square = piece.slice(1), label = `${color} ${role} on ${square}`;
            return <button key={piece} type="button" aria-label={label} title={label} aria-pressed={selected} onClick={() => setPattern((selected ? parts.filter((p) => p !== piece) : [...parts, piece]).join(" "))}>
              {createElement("piece", { className: `${role} ${color.toLowerCase()}`, "aria-hidden": true })}
              <span>{square}</span>
            </button>;
          })}</div>
        </div>)}
        <button type="button" onClick={() => setPattern(boardPatterns(fen, true).join(" "))}>Use pawns from board</button>
        <small>Other pieces and squares are unrestricted. Add empty squares below when their absence matters.</small>
      </details>
      <div className="fb-pattern-fields">
        <label>Empty squares<input value={empty} onChange={(e) => setEmpty(e.target.value)} placeholder="d4 e5 or [a-h4]" /></label>
        <label>Side to move<select value={stm} onChange={(e) => setStm(e.target.value)}><option value="">Either side</option><option value="white">White</option><option value="black">Black</option></select></label>
        <label>Exact material<input value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="KRPKR · White then Black" /></label>
        <button type="button" onClick={() => setMaterial(boardMaterial(fen))}>Use material from board</button>
        <label>White's last move<input value={whiteMove} onChange={(e) => setWhiteMove(e.target.value)} placeholder="e5 or Nxd5" /></label>
        <label>Black's last move<input value={blackMove} onChange={(e) => setBlackMove(e.target.value)} placeholder="c5 or O-O" /></label>
      </div>
      <small>Move conditions describe the move just played; values in the two move fields are alternatives. To require a White move followed by a Black move, use a sequence.</small>
    </> : <>
      <label>Example pattern<select defaultValue="" onChange={(e) => { const preset = scoutPresets[Number(e.target.value)]; if (preset) { setText(JSON.stringify(preset.query, null, 2)); setError(""); } }}><option value="" disabled>Choose an example</option>{scoutPresets.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}</select></label>
      <label>Scoutfish query<textarea aria-label="Scoutfish query" autoFocus spellCheck={false} rows={9} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <details><summary>Query guide</summary>
        <p><code>sequence</code> finds conditions in order with any number of intervening moves. <code>streak</code> requires consecutive half-moves. A list within a move or material rule means alternatives; piece patterns are all required.</p>
        <pre>{'{"sequence":[{"white-move":"f4"},{"black-move":"d5"},{"pattern":["Pe5"]}]}'}</pre>
        <p><code>material: "KRPKR"</code> means White king, rook, pawn against Black king and rook, with no other pieces. <code>imbalance: "PPvN"</code> compares pawn count and non-pawn material value.</p>
        <p><code>attack: [["N??", "q??"]]</code> finds a White knight attacking a Black queen. Attacks follow piece geometry and blockers; pinned pieces still attack. It does not claim that a capture wins material.</p>
        <p>Other rules: <code>moved</code>, <code>captured</code> (uppercase piece types), <code>result</code>, <code>result-type</code> (mate/stalemate), <code>stm</code>. A move's check/mate suffix is ignored; promotion type and captures are matched.</p>
      </details>
    </>}
    <p className="fb-muted">Scoutfish runs on your device. The first search prepares a reusable index. Searches cover played main lines, including games starting from FEN; annotated side variations are excluded.</p>
    {error && <p className="fb-error" role="alert">{error}</p>}
    <div className="fb-actions"><button className="primary" type="submit">Search patterns</button><button type="button" onClick={onCancel}>Cancel</button></div>
  </form>;
}
