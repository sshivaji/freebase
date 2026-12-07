import { createServer } from 'node:http';
import { fetchTwicIssues, fetchTwicZip } from './twic-source';

const port = Number(process.env.FREEBASE_TWIC_PORT || 8763);
const checkInterval = 60 * 60 * 1000;
type Catalog = { checkedAt: number; issues: Awaited<ReturnType<typeof fetchTwicIssues>> };
let saved: Catalog | undefined;
let checking: Promise<Catalog> | undefined;
const transfers = new Map<number, Promise<Buffer>>();

async function catalog() {
  if (saved && Date.now() - saved.checkedAt < checkInterval) return saved;
  return checking ??= fetchTwicIssues().then(issues => {
    if (saved && issues[0].issue < saved.issues[0].issue) return saved;
    saved = { checkedAt: Date.now(), issues: issues.slice(0, 12) };
    return saved;
  }).catch(error => {
    if (saved) return saved;
    throw error;
  }).finally(() => { checking = undefined; });
}

createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  const path = request.url;
  if (request.method !== 'GET') {
    response.writeHead(405, { Allow: 'GET' }).end();
    return;
  }
  const issue = Number(/^\/twic(\d{1,6})g\.zip$/.exec(path ?? '')?.[1]);
  if (path !== '/catalog.json' && !Number.isSafeInteger(issue)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const available = await catalog();
    if (path === '/catalog.json') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(available));
      return;
    }
    if (!available.issues.some(entry => entry.issue === issue)) {
      response.writeHead(404).end();
      return;
    }
    let transfer = transfers.get(issue);
    if (!transfer) {
      if (transfers.size >= 4) {
        response.writeHead(503, { 'Retry-After': '15' }).end();
        return;
      }
      // Share only in-flight transfers. Keep metadata, never store the archives.
      transfer = fetchTwicZip(issue).finally(() => transfers.delete(issue));
      transfers.set(issue, transfer);
    }
    const archive = await transfer;
    response.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': archive.length }).end(archive);
  } catch (error) {
    console.error('TWIC source:', error instanceof Error ? error.message : String(error));
    response.writeHead(503).end();
  }
}).listen(port, '127.0.0.1');
