import { glyph, moveLabel, type GameTree } from "./model";
import { hasDiagram, prose } from "./annotations";
import { diagramUrl, escapeHtml as escape } from "./diagram";
import { storedScore } from "./EvaluationChart";
export interface PrintOptions { variations: boolean; comments: boolean; currentDiagram: boolean; markedDiagrams: boolean; orientation: "white" | "black"; firstMoves?: number }

/** No scripts or external resources: safe to preview, download and print offline. */
function gameContent(tree: GameTree, current: number, options: PrintOptions): { title: string; body: string } {
  const h = tree.headers;
  const title = `${h.White || "White"} — ${h.Black || "Black"}`;
  const diagram = (id: number) => `<figure><img src="${diagramUrl(tree.nodes[id].fen, options.orientation, tree.nodes[id].comment)}" alt="${escape(id ? `Position after ${moveLabel(tree, id)}` : "Starting position")}"/><figcaption>${escape(id ? `After ${moveLabel(tree, id)}` : "Starting position")} · ${tree.nodes[id].fen.split(" ")[1] === "w" ? "White" : "Black"} to move</figcaption></figure>`;
  const comment = (text: string) => options.comments && prose(text) ? `<span class="comment">${escape(prose(text))}</span> ` : "";
  const maxPly = options.firstMoves && options.firstMoves > 0 ? Math.floor(options.firstMoves) * 2 : Infinity;
  let shortened = false;
  function line(start: number, depth: number, ply: number): string {
    if (depth > 100) return '<span class="comment">Further nested analysis is available in the PGN.</span>';
    const parts: string[] = []; let id = start, numberBlack = true;
    while (true) {
      if (ply > maxPly) { parts.push(" … "); if (!depth) shortened = true; break; }
      const n = tree.nodes[id], parent = tree.nodes[n.parent!];
      const label = parent.fen.split(" ")[1] === "w" || numberBlack || (options.comments && n.before.trim()) ? moveLabel(tree, id).replace("…", "...") : n.san;
      const score = options.comments ? storedScore(n.comment) : undefined;
      const marked = options.markedDiagrams && hasDiagram(n.comment) && !(options.currentDiagram && current === id);
      parts.push(comment(n.before), `<b>${escape(label + n.nags.map(glyph).join(""))}</b> `, comment(n.comment), score ? `<small>(${escape(score)} White POV)</small> ` : "", marked ? diagram(id) : "");
      numberBlack = !!(options.comments && prose(n.comment)) || marked;
      if (options.variations && parent.children[0] === id && parent.children.length > 1) {
        for (const alt of parent.children.slice(1)) parts.push(`<div class="variation">(${line(alt, depth + 1, ply)})</div>`);
        numberBlack = true;
      }
      if (!n.children.length) break;
      id = n.children[0]; ply++;
    }
    return parts.join("");
  }
  const meta = [h.Event, h.Site, h.Date, h.Round && h.Round !== "?" ? `Round ${h.Round}` : "", h.ECO, h.Opening].filter((s) => s && !/^[?. \-]+$/.test(s)).map((s) => escape(s!)).join(" · ");
  return { title, body: `<h1>${escape(title)}</h1><div class="meta">${meta}</div>${options.currentDiagram ? diagram(current) : ""}<main class="notation">${comment(tree.nodes[0].comment)}${options.markedDiagrams && hasDiagram(tree.nodes[0].comment) && !(options.currentDiagram && current === 0) ? diagram(0) : ""}${tree.nodes[0].children.length ? line(tree.nodes[0].children[0], 0, 1) : ""} ${shortened ? `<span class="comment">[Excerpt · game result ${escape(h.Result || "*")}]</span>` : `<b>${escape(h.Result || "*")}</b>`}</main>` };
}

function documentHtml(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title><style>
    body{margin:0 auto;padding:28px;max-width:800px;color:#202823;background:white;font:18px/1.65 Georgia,serif}h1{font:700 26px/1.3 system-ui;margin:0 0 6px}.meta,figcaption,footer{font:14px/1.6 system-ui;color:#58655c}.notation{margin-top:24px;overflow-wrap:anywhere}.comment{font-weight:normal;white-space:pre-wrap}.variation{margin:8px 0 8px 20px;padding-left:12px;border-left:2px solid #d5ddd5;font-size:.95em}.variation b{font-weight:500}figure{break-inside:avoid;margin:22px auto;text-align:center}figure img{width:270px;max-width:100%;height:auto}footer{margin-top:24px;border-top:1px solid #ddd;padding-top:8px}small{font:13px system-ui}b{white-space:nowrap}.game-sheet + .game-sheet{margin-top:48px;border-top:1px solid #ddd;padding-top:28px}nav{font:16px/1.8 system-ui;margin-bottom:32px}nav a{color:inherit}.record{font:13px system-ui;color:#58655c}@page{margin:18mm}@media print{.game-sheet + .game-sheet{break-before:page;margin:0;padding:0;border:0}nav{display:none}body{padding:0;font-size:11pt}h1{font-size:17pt}figure img{width:62mm}.meta,figcaption,footer{font-size:9pt}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
    </style></head><body>${body}<footer>Created with Freebase · Evaluations favor White when positive and Black when negative.</footer></body></html>`;
}

export function printableGame(tree: GameTree, current: number, options: PrintOptions): string {
  const game = gameContent(tree, current, options);
  return documentHtml(game.title, game.body);
}
export interface PrintGame { tree: GameTree; number: number }
export function printableGames(games: PrintGame[], title: string, options: PrintOptions): string {
  if (options.markedDiagrams && games.reduce((sum, { tree }) => sum + tree.nodes.filter((n) => hasDiagram(n.comment)).length, 0) > 200)
    throw new Error("This collection has more than 200 marked diagrams. Turn off Marked diagrams or select fewer games.");
  const content = games.map(({ tree, number }) => ({ ...gameContent(tree, 0, options), number }));
  return documentHtml(title, `<nav aria-label="Games"><strong>${escape(title)}</strong><ol>${content.map((g, i) => `<li><a href="#game-${i + 1}">${escape(g.title)}</a></li>`).join("")}</ol></nav>` + content.map((g, i) => `<article class="game-sheet" id="game-${i + 1}"><p class="record">Database game ${g.number}</p>${g.body}</article>`).join(""));
}
