import { expect, it } from "vitest";
import { parseGame, serializeGame } from "./model";
import { hasDiagram, toggleDiagram } from "./annotations";
import { diagramSvg } from "./diagram";
import { printableGame, printableGames } from "./print-game";
const options = { variations: true, comments: true, currentDiagram: false, markedDiagrams: true, orientation: "white" as const };

it("prints all branches with numbering, escaped annotations and marked diagrams that survive PGN", () => {
  const tree = parseGame('1.e4 {<img src=x onerror=alert(1)> [%eval 0.25]} e5 (1...c5 2.Nf3) 2.Nf3 *');
  tree.headers.White = '</title><script>alert(1)</script>';
  tree.nodes[1].comment = toggleDiagram(tree.nodes[1].comment);
  const roundTrip = parseGame(serializeGame(tree));
  expect(hasDiagram(roundTrip.nodes[1].comment)).toBe(true);
  const html = printableGame(roundTrip, 1, options);
  expect(html).toContain('1... e5'); expect(html).toContain('1... c5');
  expect(html).toContain('Position after 1. e4');
  expect(html).toContain('(+0.25 White POV)');
  expect(html).toContain('&lt;script&gt;'); expect(html).not.toContain('<script>');
  expect(html).toContain('&lt;img'); expect(html).not.toContain('<img src=x');
  const mainOnly = printableGame(roundTrip, 1, { ...options, variations: false, comments: false, markedDiagrams: false });
  expect(mainOnly).not.toContain('c5'); expect(mainOnly).not.toContain('<figure>'); expect(mainOnly).not.toContain('0.25');
});
it("exports all pieces and graphical marks with correct board orientation", () => {
  const fen = '7k/8/8/8/8/8/8/K7 b - - 0 1';
  const white = diagramSvg(fen, 'white', '[%cal Ga1h8] [%csl Rh8]');
  const black = diagramSvg(fen, 'black');
  expect(white.match(/<image /g)).toHaveLength(2);
  expect(white).toContain('Black to move'); expect(white).not.toContain('undefined');
  expect(white).toContain('<polygon'); expect(white).toContain('fill="#c82f35"');
  expect(white).toContain('<image x="315" y="0"');
  expect(black).toContain('<image x="0" y="315"');
});
it("prints ordered game collections with safe links and explicit opening excerpts without changing games", () => {
  const a = parseGame('[White "<First>"]\n1.e4 e5 (1...c5 2.Nf3 d6) 2.Bc4 Nc6 1-0');
  const b = parseGame('[SetUp "1"]\n[FEN "7k/8/8/8/8/8/8/K7 b - - 0 83"]\n83...Kg8 84.Kb1 Kf8 *');
  const before = [serializeGame(a), serializeGame(b)];
  const html = printableGames([{ tree: a, number: 9 }, { tree: b, number: 2 }], '<My games>', { ...options, firstMoves: 1 });
  expect(html.match(/<!doctype html>/g)).toHaveLength(1);
  expect(html.match(/<article /g)).toHaveLength(2);
  expect(html).toContain('href="#game-2"'); expect(html).toContain('id="game-2"');
  expect(html).toContain('&lt;My games&gt;'); expect(html).toContain('&lt;First&gt;');
  expect(html).toContain('Database game 9'); expect(html).toContain('83... Kg8'); expect(html).toContain('84. Kb1');
  expect(html).not.toContain('Kf8'); expect(html).not.toContain('Bc4'); expect(html).not.toContain('Nf3');
  expect(html).toContain('[Excerpt · game result 1-0]');
  expect([serializeGame(a), serializeGame(b)]).toEqual(before);
});
