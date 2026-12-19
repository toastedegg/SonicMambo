const CACHE_NAME = 'sonicmambo-v3';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('sonicmambo-') && k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

// Network-first so capture-worklet.js and app bundles are never stuck on stale cache.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Local performances and device endpoints must never enter the offline cache.
  if (req.cache === 'no-store' || url.pathname.startsWith('/__sonicmambo/')) return;

  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp && resp.status === 200 && resp.type === 'basic' &&
            !/private|no-store/i.test(resp.headers.get('Cache-Control') || '')) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => undefined);
        }
        return resp;
      })
      .catch(() => caches.match(req)),
  );
});
