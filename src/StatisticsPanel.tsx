import { useEffect, useMemo, useState } from "react";
import type { DatabaseStats, PlayerStats, ResultGame } from "./statistics";
import type { Search } from "./model";

const points = (value: number) => Number.isInteger(value) ? String(value) : `${Math.floor(value) || ''}½`;
const resultFor = (game: ResultGame, name: string) => game.result === '1/2-1/2' ? '½' : game.result === '1-0' ? (game.white === name ? '1' : '0') : game.result === '0-1' ? (game.black === name ? '1' : '0') : '*';
export function StatisticsPanel({ stats, onSearch, onGame, onPrepare }: { stats: DatabaseStats | null; onSearch: (q: Search) => void; onGame: (id: string) => void; onPrepare?: (name: string) => void }) {
  const [mode, setMode] = useState<'players' | 'events' | 'openings' | 'table'>('players');
  const [text, setText] = useState(''), [offset, setOffset] = useState(0), [order, setOrder] = useState('games');
  useEffect(() => setOffset(0), [stats]);
  const rows = useMemo(() => {
    if (!stats) return [];
    const entries = mode === 'events' ? stats.events.map((event) => ({ name: event.name, event }))
      : mode === 'openings' ? Object.entries(stats.openings).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }))
      : stats.players.slice().sort((a, b) => order === 'name' ? a.name.localeCompare(b.name) : order === 'points' || mode === 'table' ? b.points - a.points || a.name.localeCompare(b.name) : b.white + b.black - a.white - a.black).map((player) => ({ name: player.name, player }));
    return entries.filter((entry) => entry.name.toLocaleLowerCase().includes(text.toLocaleLowerCase()));
  }, [stats, mode, text, order]);
  const shown = rows.slice(Math.min(offset, Math.max(0, Math.floor((rows.length - 1) / 50) * 50)), offset + 50);
  const rivals = useMemo(() => {
    const map = new Map<string, ResultGame[]>();
    for (const game of stats?.games || []) for (const [a, b] of [[game.white, game.black], [game.black, game.white]]) {
      const key = JSON.stringify([a, b]), list = map.get(key) || []; list.push(game); map.set(key, list);
    }
    return map;
  }, [stats]);
  const standings = (row: PlayerStats) => <><td>{row.white}</td><td>{row.black}</td><td>{row.wins} / {row.draws} / {row.losses}</td><td>{row.unfinished || '—'}</td><td>{points(row.points)}</td></>;
  const grid = mode === 'table' && stats && !stats.tableLimited && stats.players.length <= 32;
  const tablePlayers = useMemo(() => (stats?.players || []).slice().sort((a, b) => b.points - a.points || a.name.localeCompare(b.name)), [stats]);
  return <div className="fb-statistics">
    <div className="fb-section-head"><strong>Database statistics</strong><small>{stats ? `${stats.count.toLocaleString()} games in current filter` : 'Loading statistics…'}</small></div>
    <div className="fb-statistics-controls">
      <label>Show<select aria-label="Statistics view" value={mode} onChange={(e) => { setMode(e.target.value as typeof mode); setOffset(0); setText(''); }}>
        <option value="players">Players</option><option value="events">Events</option><option value="openings">Openings</option><option value="table">Crosstable</option>
      </select></label>
      {!grid && <><label>Find<input aria-label="Find in statistics" value={text} onChange={(e) => { setText(e.target.value); setOffset(0); }}/></label>
        {mode === 'players' && <label>Order<select aria-label="Player statistics order" value={order} onChange={(e) => { setOrder(e.target.value); setOffset(0); }}><option value="games">Most games</option><option value="name">Name</option><option value="points">Points</option></select></label>}</>}
    </div>
    {mode === 'players' && onPrepare && <p className="fb-muted">Click a name to select their games, or <strong>Prepare…</strong> to open their preparation report.</p>}
    {mode === 'table' && <p className="fb-muted">Results from the currently filtered games, sorted by points. Filter to one event for a tournament table. Tournament tie-breaks and unrecorded games are not inferred. Click a result to replay its game.</p>}
    {mode === 'table' && stats?.players.some((p) => p.name === '?') && <p className="fb-muted">Some player names are unknown. Complete those headers for meaningful standings.</p>}
    {mode === 'table' && stats && !grid && <p className="fb-muted">Showing standings. The opponent grid is available for up to 32 players and 10,000 games.</p>}
    {stats && <div className="fb-statistics-scroll"><table>
      {grid ? <><thead><tr><th>Player</th><th>Points</th>{tablePlayers.map((p, i) => <th key={p.name} title={p.name}>{i + 1}</th>)}</tr></thead><tbody>{tablePlayers.map((p, i) => <tr key={p.name}><th>{i + 1}. {p.name}</th><td>{points(p.points)}</td>{tablePlayers.map((opponent) => <td key={opponent.name}>{p.name === opponent.name ? '×' : (rivals.get(JSON.stringify([p.name, opponent.name])) || []).map((g) => <button key={g.id} onClick={() => onGame(g.id)} title={`${g.white} — ${g.black} · ${g.result} · Round ${g.round}`} aria-label={`Replay ${g.white} against ${g.black}, round ${g.round}`}>{resultFor(g, p.name)}</button>)}</td>)}</tr>)}</tbody></>
      : <><thead><tr><th>{mode === 'events' ? 'Event' : mode === 'openings' ? 'ECO' : 'Player'}</th>{mode === 'events' ? <><th>Games</th><th>First / latest</th></> : mode === 'openings' ? <th>Games</th> : <><th>White</th><th>Black</th><th>W / D / L</th><th>*</th><th>Points</th></>}</tr></thead><tbody>{shown.map((row) => <tr key={row.name}><td><button disabled={mode === 'openings' && row.name === 'Unclassified'} onClick={() => onSearch(mode === 'events' ? { event: row.name, eventExact: true } : mode === 'openings' ? { eco: row.name } : { white: row.name, black: undefined, ignoreColors: true, exactPlayers: true })}>{row.name}</button>{mode === 'players' && onPrepare && row.name !== '?' && <button className="fb-prepare-player" aria-label={`Prepare against ${row.name}`} onClick={() => onPrepare(row.name)}>Prepare…</button>}</td>{'event' in row ? <><td>{row.event.games.toLocaleString()}</td><td>{row.event.first || '—'} / {row.event.last || '—'}</td></> : 'count' in row ? <td>{row.count.toLocaleString()}</td> : standings(row.player)}</tr>)}</tbody></>}
    </table></div>}
    {!grid && stats && <div className="fb-statistics-paging"><button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous statistics</button><span>{rows.length ? `${Math.min(offset + 1, rows.length)}–${Math.min(offset + 50, rows.length)} of ${rows.length.toLocaleString()}` : 'No entries'}</span><button disabled={offset + 50 >= rows.length} onClick={() => setOffset(offset + 50)}>Next statistics</button></div>}
  </div>;
}
