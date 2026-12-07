import { createContext, type CSSProperties } from "react";

export const pieceKeys = ["wP", "wN", "wB", "wR", "wQ", "wK", "bP", "bN", "bB", "bR", "bQ", "bK"] as const;
type PieceKey = typeof pieceKeys[number];
type PieceImages = Record<PieceKey, string>;
const finishes = ["wood", "linen", "stone"] as const;
type Finish = typeof finishes[number];

export interface BoardTheme {
  format: 1;
  name: string;
  light: string;
  dark: string;
  lastMove: string;
  frame?: string;
  finish?: Finish;
  coordinates?: boolean;
  pieces?: PieceImages;
}

function preset(name: string, light: string, dark: string, lastMove: string, frame: string, finish: Finish): BoardTheme {
  return { format: 1, name, light, dark, lastMove, frame, finish };
}

export const defaultTheme = preset("Walnut & Ivory", "#ebd9b9", "#885c47", "#f0bd53", "#4a3226", "wood");

export const boardThemes: readonly BoardTheme[] = [
  defaultTheme,
  preset("Ocean Slate", "#e4edef", "#527a8e", "#eec46d", "#2c4555", "stone"),
  preset("Forest Linen", "#e6ebd4", "#61806a", "#efc567", "#344c3e", "linen"),
  preset("Maple & Cocoa", "#f3e4c6", "#a0714a", "#efbe4e", "#634331", "wood"),
  preset("Ink & Porcelain", "#edf0ef", "#565f6c", "#edc773", "#2e3640", "stone"),
  preset("Terracotta", "#f7deca", "#b77362", "#e9b840", "#6d463e", "linen"),
  preset("Rosewood", "#f0d2bf", "#875762", "#f0bf6a", "#50313a", "wood"),
  preset("Amethyst", "#f0e8f0", "#8b759b", "#f4ca73", "#534261", "stone"),
  preset("Olive Linen", "#f0eacc", "#8a8957", "#f1be64", "#565436", "linen"),
  preset("Birch", "#f1eadc", "#a68b6f", "#a9c963", "#6a5744", "wood"),
  preset("Espresso", "#e3cba8", "#6c4a43", "#f6c465", "#3f2b29", "wood"),
  { format: 1, name: "Freebase green", light: "#e9ead7", dark: "#8ca184", lastMove: "#d9c74d" },
];

export const maxPieceBytes = 96 * 1024;
export const maxThemeBytes = 1_600_000;
const storageKey = "freebase.boardTheme2d";

export function validateTheme(value: unknown): BoardTheme {
  const theme = value as Partial<BoardTheme> | null;
  if (!theme || theme.format !== 1 || typeof theme.name !== "string" || !theme.name.trim() || theme.name.trim().length > 80)
    throw new Error("Choose a Freebase board theme with a name.");
  const { light, dark, lastMove, frame, finish, coordinates } = theme;
  if (typeof light !== "string" || typeof dark !== "string" || typeof lastMove !== "string" ||
      ![light, dark, lastMove].every(color => /^#[0-9a-f]{6}$/i.test(color)))
    throw new Error("Board colors must use six-digit hex values such as #e9ead7.");
  if (frame !== undefined && (typeof frame !== "string" || !/^#[0-9a-f]{6}$/i.test(frame)))
    throw new Error("The frame color must use a six-digit hex value.");
  if (finish !== undefined && !finishes.includes(finish))
    throw new Error("Choose a wood, linen, or stone finish.");
  if (coordinates !== undefined && typeof coordinates !== "boolean")
    throw new Error("Coordinates must be true or false.");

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

  return {
    format: 1, name: theme.name.trim(), light, dark, lastMove,
    ...(frame !== undefined && { frame }), ...(finish !== undefined && { finish }),
    ...(coordinates !== undefined && { coordinates }), ...(pieces && { pieces }),
  };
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

export function matchingBoardPreset(theme: BoardTheme) {
  return theme.pieces ? undefined : boardThemes.find(preset =>
    preset.name === theme.name && preset.light === theme.light && preset.dark === theme.dark &&
    preset.lastMove === theme.lastMove && preset.frame === theme.frame && preset.finish === theme.finish);
}

export function readBoardTheme(): BoardTheme {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "null");
    const theme = validateTheme(stored);
    // Older presets saved coordinates automatically, before the checkbox existed.
    return theme.coordinates && stored.coordinatesCustomized !== true && matchingBoardPreset(theme)
      ? { ...theme, coordinates: false } : theme;
  } catch { return defaultTheme; }
}

export function storeBoardTheme(theme: BoardTheme) {
  localStorage.setItem(storageKey, JSON.stringify({ ...theme, coordinatesCustomized: true }));
}

export function boardThemeStyle(theme: BoardTheme): CSSProperties {
  const { light, dark, lastMove, frame, finish, pieces } = theme;
  return {
    "--fb-2d-board": `conic-gradient(from 90deg, ${light} 0 25%, ${dark} 0 50%, ${light} 0 75%, ${dark} 0)`,
    "--fb-2d-last-move": `${lastMove}66`,
    ...(frame && { "--fb-board-frame": frame }),
    ...(finish && { "--fb-board-texture": `var(--fb-finish-${finish})` }),
    ...(pieces && Object.fromEntries(pieceKeys.map(key => [`--fb-piece-${key}`, `url("${pieces[key]}")`]))),
  } as CSSProperties;
}

export function boardThemeContext(theme: BoardTheme) {
  return { style: boardThemeStyle(theme), customPieces: !!theme.pieces, framed: !!theme.frame, coordinates: !!theme.coordinates };
}

export const BoardThemeContext = createContext<ReturnType<typeof boardThemeContext> | undefined>(undefined);
