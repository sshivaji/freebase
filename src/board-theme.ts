import { createContext, type CSSProperties } from "react";

export const pieceKeys = ["wP", "wN", "wB", "wR", "wQ", "wK", "bP", "bN", "bB", "bR", "bQ", "bK"] as const;
type PieceKey = typeof pieceKeys[number];
type PieceImages = Record<PieceKey, string>;

export interface BoardTheme {
  format: 1;
  name: string;
  light: string;
  dark: string;
  lastMove: string;
  pieces?: PieceImages;
}

export const defaultTheme: BoardTheme = {
  format: 1, name: "Freebase green", light: "#e9ead7", dark: "#8ca184", lastMove: "#d9c74d",
};

export const maxPieceBytes = 96 * 1024;
export const maxThemeBytes = 1_600_000;
const storageKey = "freebase.boardTheme2d";

export function validateTheme(value: unknown): BoardTheme {
  const theme = value as Partial<BoardTheme> | null;
  if (!theme || theme.format !== 1 || typeof theme.name !== "string" || !theme.name.trim() || theme.name.trim().length > 80)
    throw new Error("Choose a Freebase board theme with a name.");
  const { light, dark, lastMove } = theme;
  if (typeof light !== "string" || typeof dark !== "string" || typeof lastMove !== "string" ||
      ![light, dark, lastMove].every(color => /^#[0-9a-f]{6}$/i.test(color)))
    throw new Error("Board colors must use six-digit hex values such as #e9ead7.");

  let pieces: PieceImages | undefined;
  if (theme.pieces !== undefined) {
    const images = theme.pieces;
    if (!images || typeof images !== "object" || Object.keys(images).length !== pieceKeys.length ||
        !pieceKeys.every(key => typeof images[key] === "string" &&
          images[key].length <= maxPieceBytes * 4 / 3 + 30 &&
          /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(images[key])))
      throw new Error("A piece set needs all twelve pieces as embedded PNG or WebP images.");
    pieces = images;
  }

  return { format: 1, name: theme.name.trim(), light, dark, lastMove, ...(pieces && { pieces }) };
}

export async function checkPieceImages(pieces?: PieceImages) {
  if (!pieces) return;
  await Promise.all(pieceKeys.map(async key => {
    const img = new Image();
    img.src = pieces[key];
    try { await img.decode(); }
    catch { throw new Error(`Could not read the image for ${key}.`); }
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth > 1024 || img.naturalHeight > 1024)
      throw new Error(`The image for ${key} must fit within 1024 × 1024 pixels.`);
  }));
}

export function readBoardTheme(): BoardTheme {
  try { return validateTheme(JSON.parse(localStorage.getItem(storageKey) || "null")); }
  catch { return defaultTheme; }
}

export function storeBoardTheme(theme: BoardTheme) {
  localStorage.setItem(storageKey, JSON.stringify(theme));
}

export function boardThemeStyle(theme: BoardTheme): CSSProperties {
  const { light, dark, lastMove, pieces } = theme;
  return {
    "--fb-2d-board": `conic-gradient(from 90deg, ${light} 0 25%, ${dark} 0 50%, ${light} 0 75%, ${dark} 0)`,
    "--fb-2d-last-move": `${lastMove}66`,
    ...(pieces && Object.fromEntries(pieceKeys.map(key => [`--fb-piece-${key}`, `url("${pieces[key]}")`]))),
  } as CSSProperties;
}

export const BoardThemeContext = createContext<{ style: CSSProperties; customPieces: boolean } | undefined>(undefined);
