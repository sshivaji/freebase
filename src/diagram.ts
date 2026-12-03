import { Chess } from "chess.js";
import pieceStyle from "chessground/assets/chessground.cburnett.css?raw";
import { drawings } from "./annotations";

const roles: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const pieces = new Map([...pieceStyle.matchAll(/piece\.(\w+)\.(white|black)\s*\{\s*background-image:\s*url\('([^']+)'\)/g)].map((m) => [m[1] + "." + m[2], m[3]]));
const colors: Record<string, string> = { green: "#26873b", red: "#c82f35", blue: "#3671c5", yellow: "#dda323" };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Self-contained vector diagram using the same licensed pieces as the board. */
export function diagramSvg(fen: string, orientation: "white" | "black" = "white", comment = ""): string {
  const board = new Chess(fen), parts: string[] = [];
  const at = (square: string) => {
    let file = square.charCodeAt(0) - 97, rank = 8 - Number(square[1]);
    if (orientation === "black") { file = 7 - file; rank = 7 - rank; }
    return [file * 45, rank * 45];
  };
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++)
    parts.push(`<rect x="${x * 45}" y="${y * 45}" width="45" height="45" fill="${(x + y) % 2 ? "#92a083" : "#eeeeda"}"/>`);
  for (const shape of drawings(comment).filter((s) => !s.dest)) {
    const [x, y] = at(shape.orig);
    parts.push(`<rect x="${x}" y="${y}" width="45" height="45" fill="${colors[shape.brush || "green"]}" opacity=".4"/>`);
  }
  for (const p of board.board().flat()) if (p) {
    const [x, y] = at(p.square), name = roles[p.type] + "." + (p.color === "w" ? "white" : "black");
    parts.push(`<image x="${x}" y="${y}" width="45" height="45" href="${pieces.get(name)}"/>`);
  }
  for (const shape of drawings(comment).filter((s) => s.dest && s.dest !== s.orig)) {
    const [x1, y1] = at(shape.orig).map((n) => n + 22.5), [x2, y2] = at(shape.dest!).map((n) => n + 22.5);
    const angle = Math.atan2(y2 - y1, x2 - x1), back = angle + Math.PI;
    const wing = (offset: number) => `${x2 + 13 * Math.cos(back + offset)},${y2 + 13 * Math.sin(back + offset)}`;
    parts.push(`<g stroke="${colors[shape.brush || "green"]}" fill="${colors[shape.brush || "green"]}" opacity=".75"><line x1="${x1}" y1="${y1}" x2="${x2 + 7 * Math.cos(back)}" y2="${y2 + 7 * Math.sin(back)}" stroke-width="7"/><polygon points="${x2},${y2} ${wing(.55)} ${wing(-.55)}"/></g>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 360" width="720" height="720" role="img"><title>${board.turn() === "w" ? "White" : "Black"} to move</title><desc>${escapeHtml(fen)}</desc>${parts.join("")}</svg>`;
}
export const diagramUrl = (fen: string, orientation: "white" | "black" = "white", comment = "") => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(diagramSvg(fen, orientation, comment));
export async function diagramPng(svg: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image(); image.src = url; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1440;
    const context = canvas.getContext("2d"); if (!context) throw new Error("Image export is unavailable in this browser.");
    context.drawImage(image, 0, 0, 1440, 1440);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not create the board image.")), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}
