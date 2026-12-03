#!/usr/bin/env node
// A local-only friendly address. Keep the canonical origin so existing browser
// databases, engine preferences and cached books remain available.
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const target = "http://127.0.0.1:5290/freebase/";
let app, starting, closing = false;

async function existingApp() {
  let response;
  try { response = await fetch(target, { signal: AbortSignal.timeout(2000) }); }
  catch (error) {
    if (error.cause?.code === "ECONNREFUSED") return false;
    throw new Error("The existing local server is not responding. Try again shortly.");
  }
  if (response.ok && (await response.text()).includes("<title>Freebase")) return true;
  throw new Error("Port 5290 is occupied by another app. The shortcut will not replace it.");
}

async function ensureApp() {
  if (closing) throw new Error("Freebase is stopping.");
  if (starting) return starting;
  starting = (async () => {
    if (await existingApp()) return;
    // Reuse an existing dev server when present; otherwise own this instance.
    const candidate = await createServer({ root, base: "/freebase/", server: { host: "127.0.0.1", port: 5290, strictPort: true } });
    try { await candidate.listen(); app = candidate; }
    catch (error) {
      await candidate.close();
      // Another instance may have started while we were checking.
      if (!await existingApp()) throw error;
    }
  })().finally(() => { starting = undefined; });
  return starting;
}

const shortcut = http.createServer(async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  if (request.url === "/favicon.ico") { response.writeHead(204); response.end(); return; }
  try {
    await ensureApp();
    response.writeHead(302, { Location: target });
    response.end();
  } catch (error) {
    response.writeHead(503, { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "3" });
    response.end(`Freebase could not start: ${error.message}\n`);
  }
});
shortcut.on("error", (error) => { console.error(error.message); process.exit(1); });
shortcut.listen(8080, "127.0.0.1", () => {
  console.log("Freebase shortcut: http://freebase.localhost:8080 (also http://localhost:8080)");
  void ensureApp().catch((error) => console.error(error.message));
});
async function stop() {
  if (closing) return;
  closing = true;
  shortcut.close();
  await starting?.catch(() => {});
  await app?.close();
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
