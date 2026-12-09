import type { IncomingMessage, ServerResponse } from 'node:http';
import type { TwicCatalog } from '../src/twic-manifest';
import { fetchTwicIssues, fetchTwicZip } from './twic-source';

// Both the local launcher and hosted site serve only PGNs listed by TWIC.
export function twicArchiveService() {
  let saved: TwicCatalog | undefined;
  let archived: Awaited<ReturnType<typeof fetchTwicIssues>> = [];
  let checking: Promise<TwicCatalog> | undefined;
  const transfers = new Map<number, Promise<Buffer>>();

  async function refresh() {
    const [current, older] = await Promise.allSettled([
      fetchTwicIssues(), fetchTwicIssues(fetch, 'https://theweekinchess.com/twic-archive-2'),
    ]);
    if (current.status === 'rejected') {
      if (saved) return saved;
      throw current.reason;
    }
    if (saved && current.value[0].issue < saved.issues[0].issue) return saved;
    if (older.status === 'fulfilled') archived = older.value;
    const issues = new Map([...archived, ...current.value].map(issue => [issue.issue, issue]));
    return saved = { checkedAt: Date.now(), issues: [...issues.values()].sort((a,b) => b.issue-a.issue),
      historyUnavailable: older.status === 'rejected' && !archived.length };
  }

  function catalog() {
    if (saved && Date.now() - saved.checkedAt < (saved.historyUnavailable ? 60_000 : 3_600_000)) return saved;
    return checking ??= refresh().finally(() => { checking = undefined; });
  }

  return async (file: string, request: IncomingMessage, response: ServerResponse) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method !== 'GET') { response.writeHead(405, { Allow: 'GET' }).end(); return; }
    const match = /^twic([1-9]\d{0,5})g\.zip$/.exec(file);
    if (file !== 'catalog.json' && !match) { response.writeHead(404).end(); return; }
    try {
      const available = await catalog();
      if (!match) {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(available));
        return;
      }
      const issue = Number(match[1]);
      if (!available.issues.some(entry => entry.issue === issue)) { response.writeHead(404).end(); return; }
      let transfer = transfers.get(issue);
      if (!transfer) {
        if (transfers.size >= 4) { response.writeHead(503, { 'Retry-After': '15' }).end(); return; }
        // Share in-flight transfers without storing archives on the public server.
        transfer = fetchTwicZip(issue).finally(() => transfers.delete(issue));
        transfers.set(issue, transfer);
      }
      const archive = await transfer;
      response.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': archive.length }).end(archive);
    } catch (error) {
      console.error('TWIC source:', error instanceof Error ? error.message : String(error));
      response.writeHead(503).end();
    }
  };
}
