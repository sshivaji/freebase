import { playMove, type GameTree } from './model';
import { scoreText, type EngineLine } from './engine';

/** Insert one legal move without changing the main line or adding PV annotations. */
export function insertEngineMove(source: GameTree, origin: number, move: string): GameTree {
  if (!source.nodes[origin]) throw new Error('The analyzed position is no longer in this game.');
  const tree = structuredClone(source);
  playMove(tree, origin, move);
  return tree;
}

/** Save a candidate's complete PV atomically; its score belongs to the root search. */
export function insertEngineLine(source: GameTree, origin: number, line: EngineLine, engine: string): GameTree {
  if (!source.nodes[origin] || !line.pv.length || line.pv.length > 512)
    throw new Error('This engine line is empty or too long to save. Run another search.');
  const tree = structuredClone(source);
  let current = origin, first = -1;
  for (const move of line.pv) {
    current = playMove(tree, current, move);
    if (first < 0) first = current;
  }
  const bound = line.bound === 'lower' ? 'at least ' : line.bound === 'upper' ? 'at most ' : '';
  const note = `${engine} candidate: ${bound}${scoreText(line.score)}, depth ${line.depth}, from White's perspective at the position before this move.`;
  // Never put the root search score on the PV endpoint or replace another
  // candidate's evaluation of the same root. Preserve all existing notes.
  if (!tree.nodes[first].comment.includes(note))
    tree.nodes[first].comment = [tree.nodes[first].comment, note].filter(Boolean).join(' ');
  return tree;
}
