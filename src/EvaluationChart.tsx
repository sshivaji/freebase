import { type GameTree, mainline, moveLabel } from "./model";
export function storedScore(comment: string): string | undefined {
  const value = comment.match(/\[%eval\s+([#\-+\d.]+)/)?.[1];
  if (value === undefined) return undefined;
  if (value.startsWith("#"))
    return `${value.includes("-") ? "−" : "+"}M${value.replace(/[#-]/g, "")}`;
  const n = Number(value);
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}`;
}
export function EvaluationChart({
  tree,
  current,
  onSelect,
}: {
  tree: GameTree;
  current: number;
  onSelect: (id: number) => void;
}) {
  const nodes = mainline(tree);
  if (!nodes.some((n) => storedScore(n.comment) !== undefined)) return null;
  const width = 600,
    bar = width / Math.max(1, nodes.length);
  return (
    <div className="fb-evaluation">
      <div>
        <span>Saved analysis · + White / − Black</span>
        <strong>{storedScore(tree.nodes[current].comment) || "—"}</strong>
      </div>
      <svg
        viewBox="0 0 600 64"
        aria-label="Game evaluations, click a bar to replay"
        role="group"
      >
        <line x1="0" y1="32" x2="600" y2="32" stroke="#c7d3c8" />
        {nodes.map((n, i) => {
          const raw = n.comment.match(/\[%eval\s+([#\-+\d.]+)/)?.[1];
          if (raw === undefined) return null;
          const value = raw.startsWith("#")
            ? raw.includes("-")
              ? -5
              : 5
            : Math.max(-5, Math.min(5, Number(raw)));
          return (
            <g
              key={n.id}
              tabIndex={0}
              role="button"
              aria-label={`${moveLabel(tree, n.id)}: ${storedScore(n.comment)}`}
              onClick={() => onSelect(n.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(n.id);
                }
              }}
            >
              <title>
                {moveLabel(tree, n.id)}: {storedScore(n.comment)}
              </title>
              <rect
                x={i * bar}
                y={0}
                width={bar}
                height={64}
                fill="transparent"
              />
              <rect
                x={i * bar + Math.min(1, bar / 10)}
                y={value >= 0 ? 32 - value * 6 : 32}
                width={Math.max(0.5, bar - 1)}
                height={Math.max(1, Math.abs(value) * 6)}
                fill={
                  n.id === current
                    ? "#dca54c"
                    : value >= 0
                      ? "#76a584"
                      : "#425852"
                }
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
