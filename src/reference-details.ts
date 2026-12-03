export interface ReferenceDetails { eloSum: number; ratedGames: number; latestYear: number }
export const emptyReferenceDetails = (): ReferenceDetails => ({ eloSum: 0, ratedGames: 0, latestYear: 0 });
/** Each game contributes once for this move. Missing ratings are not zero Elo. */
export function addReferenceDetails(target: ReferenceDetails, rating: string, date: string) {
  const elo = Number(rating);
  if (Number.isFinite(elo) && elo > 0 && elo <= 4000) { target.eloSum += elo; target.ratedGames++; }
  const year = /^(\d{4})(?:[.-]|$)/.exec(date)?.[1];
  if (year && Number(year) > 0) target.latestYear = Math.max(target.latestYear, Number(year));
}
