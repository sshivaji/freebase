import type { DrawShape } from "chessground/draw";
const brushes: Record<string, string> = { G: "green", R: "red", B: "blue", Y: "yellow" };

/** Portable PGN arrows/squares; ignore malformed or unknown directives. */
export function drawings(comment: string): DrawShape[] {
  const result: DrawShape[] = [];
  for (const m of comment.matchAll(/\[%c(al|sl)\s+([^\]]*)\]/g)) {
    for (const token of m[2].split(",")) {
      const shape = token.trim().match(m[1] === "al" ? /^([GRBY])([a-h][1-8])([a-h][1-8])$/ : /^([GRBY])([a-h][1-8])$/);
      if (shape) result.push({ orig: shape[2] as DrawShape["orig"], dest: shape[3] as DrawShape["dest"], brush: brushes[shape[1]] });
    }
  }
  return result;
}
export function withDrawings(comment: string, shapes: DrawShape[]): string {
  const arrows: string[] = [], squares: string[] = [];
  for (const shape of shapes) {
    const color = Object.entries(brushes).find(([, brush]) => brush === shape.brush)?.[0];
    if (!color) continue;
    (shape.dest ? arrows : squares).push(color + shape.orig + (shape.dest || ""));
  }
  return [comment.replace(/\s*\[%c(?:al|sl)[^\]]*\]/g, "").trim(),
    arrows.length ? `[%cal ${[...new Set(arrows)].join(",")}]` : "",
    squares.length ? `[%csl ${[...new Set(squares)].join(",")}]` : ""].filter(Boolean).join(" ");
}
export const hasDiagram = (comment: string) => /\[%diagram\]/.test(comment);
export const toggleDiagram = (comment: string) => hasDiagram(comment)
  ? comment.replace(/\s*\[%diagram\]/g, "").trim() : (comment.trim() + " [%diagram]").trim();
export const prose = (comment: string) => comment.replace(/\[%(?:eval|clk|cal|csl|diagram)[^\]]*\]/g, "").trim();
