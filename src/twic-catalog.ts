import { sharedLibrary } from './existing-library';
import { validTwicIssue, type TwicCatalog } from './twic-manifest';

export const twicBase = new URL('data/twic/', sharedLibrary ?? new URL(import.meta.env.BASE_URL, location.origin));

export async function readTwicCatalog(signal: AbortSignal): Promise<TwicCatalog> {
  const response = await fetch(new URL('catalog.json', twicBase), {
    credentials: 'omit', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
  });
  if (!response.ok || response.status === 204 || response.headers.get('content-type')?.includes('text/html'))
    throw new Error('The TWIC archive is unavailable right now. Try again when connected.');
  const data = await response.json() as TwicCatalog;
  if (!Array.isArray(data?.issues) || !data.issues.length || !data.issues.every(validTwicIssue) || !Number.isFinite(data.checkedAt))
    throw new Error('Invalid TWIC issue list.');
  return { ...data, issues: data.issues.sort((a,b) => b.issue-a.issue) };
}
