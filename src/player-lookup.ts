import type { Search } from "./model";

export interface PlayerChoice { name: string; white: number; black: number }
export interface PlayerChoices { players: PlayerChoice[]; total: number }

/** Name suggestions use the same case-insensitive identity as exact searches. */
export class PlayerLookup {
  readonly text: string;
  readonly search: Search;
  private names = new Map<string, PlayerChoice>();
  constructor(text: string) {
    this.text = text.trim().toLocaleLowerCase();
    this.search = { white: this.text, ignoreColors: true };
  }
  add(white: string, black: string) {
    for (const [color, name] of [["white", white], ["black", black]] as const) {
      const key = name.trim().toLocaleLowerCase();
      if (!key || key === "?" || !key.includes(this.text)) continue;
      const row = this.names.get(key) || { name: name.trim(), white: 0, black: 0 };
      row[color]++;
      this.names.set(key, row);
    }
  }
  result(): PlayerChoices {
    const rank = (name: string) => name.toLocaleLowerCase() === this.text ? 0 : name.toLocaleLowerCase().startsWith(this.text) ? 1 : 2;
    const players = [...this.names.values()].sort((a, b) => rank(a.name) - rank(b.name) || b.white + b.black - a.white - a.black || a.name.localeCompare(b.name));
    return { players: players.slice(0, 20), total: players.length };
  }
}
