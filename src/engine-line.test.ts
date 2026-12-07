import { describe, expect, it } from 'vitest';
import { insertEngineLine, insertEngineMove } from './engine-line';
import { parseGame, mainline, serializeGame } from './model';
import { parseInfo, pvSan, type EngineLine } from './engine';

it('numbers White moves and only adds an ellipsis when the engine line begins with Black', () => {
  const tree = parseGame('1.d4 *');
  const moves = ['d2d4', 'd7d5', 'c2c4', 'e7e6'];
  expect(pvSan(tree.nodes[0].fen, moves).map(move => move.label))
    .toEqual(['1. d4', 'd5', '2. c4', 'e6']);
  expect(pvSan(tree.nodes[1].fen, moves.slice(1)).map(move => move.label))
    .toEqual(['1… d5', '2. c4', 'e6']);
});

const info = (pv: string[], value = 32): EngineLine => ({ depth: 12, multipv: 2, score: {type:'cp',value}, pv, nodes: 1, nps: 1 });
describe('saving engine variations', () => {
  it('inserts one legal move, preserves the mainline and annotations, and rejects invalid moves atomically', () => {
    const source = parseGame('1.e4 $1 {Keep note} e5 2.Nf3 Nc6 *'), before = serializeGame(source);
    const inserted = insertEngineMove(source, 1, 'c7c5');
    expect(serializeGame(source)).toBe(before);
    expect(mainline(inserted).map((n) => n.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(inserted.nodes[1].comment).toBe('Keep note');
    expect(inserted.nodes[1].nags).toEqual([1]);
    const candidate = inserted.nodes.find((n) => n.uci === 'c7c5')!;
    expect(candidate.parent).toBe(1);
    expect(candidate.children).toEqual([]);
    expect(candidate.comment).toBe('');
    expect(serializeGame(insertEngineMove(inserted, 1, 'c7c5'))).toBe(serializeGame(inserted));
    expect(() => insertEngineMove(source, 1, 'e2e4')).toThrow();
    expect(() => insertEngineMove(source, 999, 'c7c5')).toThrow();
    expect(serializeGame(source)).toBe(before);
  });
  it('keeps the full legal line and attaches its root score to the first move, without altering source notes', () => {
    const pv = mainline(parseGame('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6 8.c3 O-O 9.h3 Nb8 *')).map(n=>n.uci);
    const source=parseGame('1.d4 {Original main line} d5 (1...Nf6) *'), before=serializeGame(source);
    const result=insertEngineLine(source,0,info(pv),'Test engine');
    expect(serializeGame(source)).toBe(before);
    expect(mainline(result).map(n=>n.san)).toEqual(['d4','d5']);
    let node=result.nodes[0];
    for(const uci of pv) node=result.nodes[node.children.find(id=>result.nodes[id].uci===uci)!];
    expect(node.san).toBe('Nb8'); expect(node.comment).not.toContain('0.32');
    const first=result.nodes.find(n=>n.uci==='e2e4')!;
    expect(first.comment).toContain('+0.32, depth 12');
    expect(first.comment).toContain('at the position before this move');
    expect(result.nodes[0].comment).not.toContain('[%eval');
    expect(serializeGame(insertEngineLine(result,0,info(pv),'Test engine'))).toBe(serializeGame(result));
    const roundTrip=parseGame(serializeGame(result));
    expect(roundTrip.nodes.some(n=>n.san==='Nb8')).toBe(true);
  });
  it('rejects an illegal continuation atomically', () => {
    const source=parseGame('1.e4 {keep} *'),before=serializeGame(source);
    expect(()=>insertEngineLine(source,1,info(['e7e5','e7e5']),'Engine')).toThrow();
    expect(serializeGame(source)).toBe(before);
    expect(()=>insertEngineLine(source,1,info([]),'Engine')).toThrow('empty');
  });
  it('preserves Black-root score signs and reverses UCI bounds when converting to White', () => {
    const source=parseGame('1.e4 *');
    const lower=parseInfo('info depth 8 score cp 75 lowerbound pv c7c5 g1f3','b')!;
    expect(lower.score.value).toBe(-75); expect(lower.bound).toBe('upper');
    const result=insertEngineLine(source,1,lower,'Test engine');
    expect(result.nodes.find(n=>n.san==='c5')?.comment).toContain('at most -0.75');
    expect(parseInfo('info depth 8 score cp 75 upperbound pv c7c5','b')?.bound).toBe('lower');
    expect(parseInfo('info depth 8 score cp 75 lowerbound pv e2e4','w')?.bound).toBe('lower');
  });
});
