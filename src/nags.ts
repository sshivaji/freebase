export type AnnotationKind = "move" | "position";

export const MOVE_ANNOTATIONS = [
  { nag: 1, symbol: "!", label: "Good move" },
  { nag: 2, symbol: "?", label: "Mistake" },
  { nag: 3, symbol: "!!", label: "Brilliant move" },
  { nag: 4, symbol: "??", label: "Blunder" },
  { nag: 5, symbol: "!?", label: "Interesting move" },
  { nag: 6, symbol: "?!", label: "Dubious move" },
];

export const POSITION_ANNOTATIONS = [
  { nag: 10, label: "= Equal chances" },
  { nag: 13, label: "∞ Unclear position" },
  { nag: 14, label: "⩲ (+=) White slightly better" },
  { nag: 15, label: "⩱ (=+) Black slightly better" },
  { nag: 16, label: "± White advantage" },
  { nag: 17, label: "∓ Black advantage" },
  { nag: 18, label: "+- White winning" },
  { nag: 19, label: "-+ Black winning" },
];

// PGN assigns 1–6 to move quality and 10–21 to position evaluations.
// Imported assessments without a toolbar entry must also replace/clear safely.
// Keep thematic annotations such as zugzwang (22/23) independently.
export const isAnnotationNag = (nag: number, kind: AnnotationKind) =>
  kind === "move" ? nag >= 1 && nag <= 6 : nag >= 10 && nag <= 21;

export function replaceAnnotation(nags: number[], kind: AnnotationKind, nag: number): number[] {
  return [...nags.filter((n) => !isAnnotationNag(n, kind)), ...(nag ? [nag] : [])];
}
