const scope = self.registration.scope;
const prefix = "chesswizard-board-";
const cacheName = prefix + REVISION;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await cache.addAll(FILES.map(file => new Request(new URL(file, scope), { cache: "reload" })));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const {request} = event;
  if (request.method !== "GET" || !request.url.startsWith(scope)) return;
  let save;
  const response = (async () => {
    const cache = await caches.open(cacheName);
    if (request.mode === "navigate") {
      const path = new URL(request.url).pathname;
      const base = new URL(scope).pathname;
      if (path === base || path === base + "index.html") {
        const saved = await cache.match(new URL("index.html", scope));
        try {
          const online = await fetch(request, { cache: "no-cache" });
          return online.ok ? online : saved ?? online;
        } catch (error) {
          if (saved) return saved;
          throw error;
        }
      }
    }
    const hit = await cache.match(request);
    if (hit) return hit;
    const fetched = await fetch(request);
    if (fetched.ok && typeof CACHE_ON_USE !== "undefined" &&
        CACHE_ON_USE.test(new URL(request.url).pathname.slice(new URL(scope).pathname.length))) {
      save = cache.put(request, fetched.clone()).catch(() => {});
    }
    return fetched;
  })();
  event.respondWith(response);
  event.waitUntil(response.then(() => save, () => {}));
});
