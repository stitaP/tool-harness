// SourceMind PWA Service Worker
// Adapted from portalforge/public/sw.js.

export const CACHE_VERSION = 'v2';
export const CACHE_PREFIX = 'sourcemind-static-';
export const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

export const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/manifest.json',
  '/js/api.mjs',
  '/js/mindmap.mjs',
  '/js/app.mjs',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function' && self.caches) {
  self.addEventListener('install', (event) => {
    event.waitUntil(
      self.caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()),
    );
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      self.caches.keys().then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => self.caches.delete(k)),
        ),
      ).then(() => self.clients.claim()),
    );
  });

  self.addEventListener('fetch', (event) => {
    const req = event.request;
    const url = new URL(req.url);
    if (req.method !== 'GET' || url.origin !== self.location.origin) return;

    if (url.pathname.startsWith('/api/')) {
      event.respondWith(
        fetch(req).catch(
          () => new Response(JSON.stringify({ error: 'Offline' }), {
            status: 503,
            headers: { 'content-type': 'application/json' },
          }),
        ),
      );
      return;
    }

    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res?.ok) {
            const copy = res.clone();
            self.caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => self.caches.match(req).then((cached) => cached || self.caches.match('/index.html'))),
    );
  });
}
