const figurines: Record<string, string> = {
  K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘",
};

/** Display SAN with the same figurines for both sides, including promotions.
 * The game model and PGN serialization always retain ordinary SAN letters. */
export function FigurineMove({ san }: { san: string }) {
  return (
    <span className="fb-san" aria-label={san}>
      {san.split(/([KQRBN])/).map((part, i) => figurines[part]
        ? <span className="fb-figurine" key={i}>{figurines[part]}</span>
        : part)}
    </span>
  );
}
