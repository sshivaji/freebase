export const TWIC_SOURCE = 'https://theweekinchess.com/twic';
export const MAX_TWIC_BYTES = 100 * 1024 * 1024;
export const MAX_TWIC_ZIP_BYTES = 30 * 1024 * 1024;
export interface TwicIssue {
  issue: number;
  published: string;
  games: number;
}
export interface TwicCatalog {
  checkedAt: number;
  issues: TwicIssue[];
  historyUnavailable?: boolean;
}
export interface TwicManifest extends TwicIssue {
  format: 1;
  file: string;
  bytes: number;
  sha256: string;
  source: string;
  checkedAt: number;
  stale?: boolean;
}
export function validTwicIssue(value: TwicIssue) {
  return value && Number.isSafeInteger(value.issue) && value.issue > 0 && value.issue <= 100000 &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.published) && Number.isFinite(Date.parse(value.published)) &&
    Number.isSafeInteger(value.games) && value.games > 0 && value.games <= 1000000;
}
export function validateTwicManifest(value: TwicManifest): TwicManifest {
  if (!validTwicIssue(value) || value.format !== 1 ||
      value.file !== `twic${value.issue}.pgn` || value.source !== TWIC_SOURCE ||
      !Number.isSafeInteger(value.bytes) || value.bytes < 1 || value.bytes > MAX_TWIC_BYTES ||
      !/^[a-f0-9]{64}$/.test(value.sha256) || !Number.isFinite(value.checkedAt))
    throw new Error('Invalid TWIC download information.');
  return value;
}
