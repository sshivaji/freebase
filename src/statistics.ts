export interface PlayerStats { name: string; white: number; black: number; wins: number; draws: number; losses: number; unfinished: number; points: number }
export interface EventStats { name: string; games: number; first: string; last: string }
export interface ResultGame { id: string; white: string; black: string; result: string; round: string }
export interface DatabaseStats { count: number; players: PlayerStats[]; openings: Record<string, number>; events: EventStats[]; games: ResultGame[]; tableLimited: boolean }

/** Header-only summary shared by small databases and the native bulk catalog. */
export class Statistics {
  private players = new Map<string, PlayerStats>();
  private events = new Map<string, EventStats>();
  private openings: Record<string, number> = Object.create(null);
  private games: ResultGame[] = [];
  private count = 0;
  add(header: (name: string) => string, id: string) {
    this.count++;
    const result = header('Result') || '*', white = header('White') || '?', black = header('Black') || '?';
    const eco = header('ECO') || 'Unclassified'; this.openings[eco] = (this.openings[eco] || 0) + 1;
    const name = header('Event') || '?', date = header('Date');
    const event = this.events.get(name) || { name, games: 0, first: '', last: '' };
    event.games++;
    if (/^\d{4}\./.test(date)) { if (!event.first || date < event.first) event.first = date; if (!event.last || date > event.last) event.last = date; }
    this.events.set(name, event);
    for (const [color, name] of [['white', white], ['black', black]] as const) {
      const player = this.players.get(name) || { name, white: 0, black: 0, wins: 0, draws: 0, losses: 0, unfinished: 0, points: 0 };
      player[color]++;
      if (result === '1/2-1/2') { player.draws++; player.points += .5; }
      else if (result === (color === 'white' ? '1-0' : '0-1')) { player.wins++; player.points++; }
      else if (result === '1-0' || result === '0-1') player.losses++;
      else player.unfinished++;
      this.players.set(name, player);
    }
    // A crosstable is useful for an event or selection, not a million-game base.
    // Keep summary counts exact while bounding detailed per-game results.
    if (this.count <= 10000) this.games.push({ id, white, black, result, round: header('Round') || '?' });
    else if (this.games.length) this.games = [];
  }
  result(): DatabaseStats {
    return { count: this.count, players: [...this.players.values()].sort((a, b) => b.white + b.black - a.white - a.black || a.name.localeCompare(b.name)),
      openings: this.openings, events: [...this.events.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)), games: this.games, tableLimited: this.count > 10000 };
  }
}
