export interface LumbrasRelease {
  year: number;
  sha256: string;
  published: string;
}

export function validLumbrasRelease(release: LumbrasRelease) {
  return release && Number.isInteger(release.year) && release.year >= 2025 && release.year <= 2100 &&
    /^[a-f0-9]{64}$/.test(release.sha256) && Number.isFinite(Date.parse(release.published));
}
