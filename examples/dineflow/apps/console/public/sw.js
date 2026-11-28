// US0404: Service worker for the installable DineFlow console web app shell.
// Adapted from the owner's earlier installable team-app shell
// (oat-and-ember-bakes apps/console/public/m/sw.js): the app shell files are
// cached for installation/offline; live data (the SSE channel) is never
// cached and always goes to the network.

const CACHE = 'dineflow-console-v1';
// The shell client the app needs to boot: entry document + client script.
const SHELL = ['/', '/index.html', '/app.js', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Never intercept the live SSE channel or any non-GET request: live
  // updates and actions always come fresh from the server (no polling, no
  // cached events).
  if (url.pathname === '/events' || url.pathname.startsWith('/events/') || event.request.method !== 'GET') {
    return;
  }
  // Shell assets: network-first, falling back to the cached copy offline,
  // and refreshing the cache with the fresh response.
  if (SHELL.includes(url.pathname)) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(() => caches.match(event.request)),
    );
  }
});
