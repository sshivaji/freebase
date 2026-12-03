export const TWIC_SOURCE = 'https://theweekinchess.com/twic';
export const MAX_TWIC_BYTES = 100 * 1024 * 1024;
export interface TwicManifest {
  format: 1;
  issue: number;
  published: string;
  games: number;
  file: string;
  bytes: number;
  sha256: string;
  source: string;
  checkedAt: number;
  stale?: boolean;
}
export function validateTwicManifest(value: TwicManifest): TwicManifest {
  if (!value || value.format !== 1 || !Number.isSafeInteger(value.issue) || value.issue < 1 || value.issue > 100000 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value.published) || !Number.isFinite(Date.parse(value.published)) ||
      !Number.isSafeInteger(value.games) || value.games < 1 || value.games > 1000000 ||
      value.file !== `twic${value.issue}.pgn` || value.source !== TWIC_SOURCE ||
      !Number.isSafeInteger(value.bytes) || value.bytes < 1 || value.bytes > MAX_TWIC_BYTES ||
      !/^[a-f0-9]{64}$/.test(value.sha256) || !Number.isFinite(value.checkedAt))
    throw new Error('Invalid TWIC download information.');
  return value;
}
