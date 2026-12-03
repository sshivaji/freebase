import { expect, it } from 'vitest';
import { Statistics } from './statistics';

it('counts unfinished results separately and keeps points and events consistent', () => {
  const statistics = new Statistics();
  const rows = [
    { White: 'A', Black: 'B', Result: '1-0', Event: 'Match', Date: '2025.02.01' },
    { White: 'B', Black: 'A', Result: '1/2-1/2', Event: 'Match', Date: '2025.02.02' },
    { White: 'A', Black: 'B', Result: '*', Event: 'Match', Date: '2025.02.03' },
    { White: 'B', Black: 'A', Result: 'unknown', Event: '__proto__', Date: '????.??.??' },
  ];
  rows.forEach((row, i) => statistics.add((key) => (row as Record<string, string>)[key] || '', String(i)));
  const result = statistics.result();
  expect(result.count).toBe(4);
  expect(result.players[0]).toMatchObject({ name: 'A', wins: 1, draws: 1, losses: 0, unfinished: 2, points: 1.5 });
  expect(result.players[1]).toMatchObject({ name: 'B', wins: 0, draws: 1, losses: 1, unfinished: 2, points: .5 });
  expect(result.events[0]).toMatchObject({ name: 'Match', games: 3, first: '2025.02.01', last: '2025.02.03' });
  expect(result.games).toHaveLength(4);
});
it('bounds crosstable memory while retaining exact totals for large selections', () => {
  const statistics = new Statistics(), headers: Record<string, string> = { White: 'A', Black: 'B', Result: '0-1' };
  for (let i = 0; i < 10002; i++) statistics.add((key) => headers[key] || '', String(i));
  expect(statistics.result()).toMatchObject({ count: 10002, tableLimited: true, games: [] });
  expect(statistics.result().players.find((p) => p.name === 'B')?.points).toBe(10002);
});
