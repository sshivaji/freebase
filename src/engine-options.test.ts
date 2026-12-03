import { describe, expect, it } from 'vitest';
import { checkedParameters, optionConstraint } from './engine-options';
import { parseOption, parseInfo } from './engine';
import { analysisKey } from './analysis-cache';

const options = [
  'option name Contempt type spin default 0 min -100 max 100',
  'option name UCI_ShowWDL type check default false',
  'option name Style type combo default Normal var Normal var Very Aggressive',
  'option name Note type string default <empty>',
  'option name Threads type spin default 1 min 1 max 2048',
  'option name EvalFile type string default net.nnue',
  'option name Hash type spin default 16 min 1 max 100000',
].map((line) => parseOption(line)!);
describe('engine analysis parameters', () => {
  it('validates advertised types and ranges without silently changing requests', () => {
    const values = { Contempt: '-20', UCI_ShowWDL: 'true', Style: 'Very Aggressive', Note: 'Study' };
    expect(checkedParameters(options, values)).toEqual(values);
    for (const values of [{ Contempt: '101' }, { Contempt: '0.5' }, { Contempt: '' }, { UCI_ShowWDL: 'yes' }, { Style: 'Other' }, { Missing: '1' }] as Record<string, string>[])
      expect(() => checkedParameters(options, values)).toThrow();
  });
  it('protects browser resources and rejects protocol injection from stored preferences', () => {
    for (const values of [{ Threads: '2048' }, { Hash: '100000' }, { EvalFile: '/tmp/custom' }, { Note: 'Study\ngo infinite' }, { Note: 'x\0y' }] as Record<string, string>[])
      expect(() => checkedParameters(options, values)).toThrow();
    expect(optionConstraint(parseOption('option name UCI_Chess960 type check default false')!)).toContain('standard chess');
    expect(optionConstraint(parseOption('option name Minimal type check default false')!)).toContain('output');
  });
  it('normalizes W/D/L to White along with the score', () => {
    const raw = 'info depth 14 score cp 45 wdl 320 600 80 nodes 5000 nps 2500 pv e7e5';
    expect(parseInfo(raw, 'w')!.wdl).toEqual([320, 600, 80]);
    expect(parseInfo(raw, 'b')).toMatchObject({ score: { type: 'cp', value: -45 }, wdl: [80, 600, 320] });
  });
  it('includes parameter overrides in cache identity irrespective of property insertion order', () => {
    const base = { depth: 8, lines: 1, hash: 16 };
    const one = analysisKey('berserk', 'position startpos', { ...base, parameters: { Contempt: '20', UCI_ShowWDL: 'true' } });
    expect(one).toBe(analysisKey('berserk', 'position startpos', { ...base, parameters: { UCI_ShowWDL: 'true', Contempt: '20' } }));
    expect(one).not.toBe(analysisKey('berserk', 'position startpos', base));
  });
});
