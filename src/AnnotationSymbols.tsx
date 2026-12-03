import { glyph } from "./model";
import { isAnnotationNag, MOVE_ANNOTATIONS, POSITION_ANNOTATIONS, type AnnotationKind } from "./nags";

export function AnnotationSymbols({ nags, disabled, onChange }: {
  nags: number[];
  disabled: boolean;
  onChange: (kind: AnnotationKind, nag: number, toggle?: boolean) => void;
}) {
  const position = nags.find((n) => isAnnotationNag(n, "position")) || 0;
  return <>
    <div className="fb-move-symbols" role="group" aria-label="Move annotation">
      {MOVE_ANNOTATIONS.map(({ nag, symbol, label }) => <button key={nag}
        disabled={disabled} aria-label={`${label} (${symbol})`} aria-pressed={nags.includes(nag)}
        title={`${label} (${symbol}) · Alt+${nag} · Click again to clear`}
        aria-keyshortcuts={`Alt+${nag}`} onClick={() => onChange("move", nag, true)}>{symbol}</button>)}
      <button disabled={disabled || !nags.some((n) => isAnnotationNag(n, "move"))}
        aria-label="Clear move annotation" title="Clear move annotation"
        onClick={() => onChange("move", 0)}>×</button>
    </div>
    <select aria-label="Position assessment" title="Assess the position after the selected move"
      disabled={disabled} value={position} onChange={(e) => onChange("position", Number(e.target.value))}>
      <option value={0}>No position symbol</option>
      {POSITION_ANNOTATIONS.map(({ nag, label }) => <option key={nag} value={nag}>{label}</option>)}
      {position !== 0 && !POSITION_ANNOTATIONS.some((n) => n.nag === position) &&
        <option value={position}>Imported position symbol ({glyph(position)})</option>}
    </select>
  </>;
}
