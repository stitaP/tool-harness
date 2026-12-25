// GridSight service worker — precaches all public/ assets so the app
// works offline (PWA requirement, no build step).

const CACHE_NAME = 'gridsight-v1';

const ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/manifest.webmanifest',
  '/precache-manifest.json',
  '/service-worker.js',
  '/sw.js',
  '/sw.mjs',
  '/css/app.css',
  '/css/grid-comments.css',
  '/css/offline-indicator.css',
  '/css/workbook-toolbar.css',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/js/app.mjs',
  '/js/grid-comments.mjs',
  '/js/grid-renderer.mjs',
  '/js/offline-indicator.mjs',
  '/js/workbook-toolbar.mjs',
  '/js/components/formula-bar.mjs',
  '/js/components/grid.mjs',
  '/js/components/header.mjs',
  '/js/components/index.mjs',
  '/js/components/sheet-tabs.mjs',
  '/js/components/spreadsheet.mjs',
  '/js/components/status-bar.mjs',
  '/js/components/statusbar.mjs',
  '/js/components/table-view.mjs',
  '/js/components/toolbar.mjs',
  '/src/offline/workbook-cache.mjs',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached ?? fetch(event.request))
  );
});
