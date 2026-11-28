// US0402: Service worker placeholder for the installable DineFlow console web app shell.

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Placeholder: network-first for navigation, cache-first for static assets later.
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});
