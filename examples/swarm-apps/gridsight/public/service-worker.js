/*
 * GridSight service worker — app shell caching (US0082).
 *
 * - install: open the versioned cache and precache every URL listed in
 *   /precache-manifest.json (falling back to a built-in list if the manifest
 *   cannot be read).
 * - fetch: cache-first for same-origin GET requests; network responses for
 *   same-origin GETs are copied into the cache for later offline use.
 * - activate: delete stale GridSight shell caches whose version no longer
 *   matches the current cache version.
 */

/* Cache version derived from the GridSight 0.1.0 app-shell release. */
var CACHE_VERSION = 'gridsight-v1';
var CACHE_PREFIX = 'gridsight-shell-';
var CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;
var PRECACHE_MANIFEST_URL = '/precache-manifest.json';

var DEFAULT_PRECACHE_URLS = [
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
  '/src/offline/workbook-cache.mjs'
];

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

/** Read the precache manifest; fall back to the built-in app shell list. */
function loadPrecacheUrls() {
  return fetch(PRECACHE_MANIFEST_URL, { cache: 'no-cache' })
    .then(function (response) {
      if (!response || !response.ok) {
        throw new Error('precache manifest unavailable');
      }
      return response.json();
    })
    .then(function (urls) {
      if (!Array.isArray(urls)) {
        throw new Error('precache manifest is not an array');
      }
      return urls.map(function (entry) {
        return typeof entry === 'string' ? entry : entry && entry.url;
      }).filter(function (url) {
        return typeof url === 'string' && url.length > 0;
      });
    })
    .catch(function () {
      return DEFAULT_PRECACHE_URLS.slice();
    });
}

/** Precache the whole app shell into the versioned cache. */
function precacheAppShell() {
  return caches.open(CACHE_NAME).then(function (cache) {
    return loadPrecacheUrls().then(function (urls) {
      return cache.addAll(urls).then(function () {
        return urls;
      });
    });
  });
}

/** Cache-first lookup, network fallback, and runtime caching of same-origin GETs. */
function handleFetch(request) {
  var url = new URL(request.url);
  if (request.method !== 'GET' || !isSameOrigin(url)) {
    return fetch(request);
  }

  return caches.match(request).then(function (cached) {
    if (cached) {
      return cached;
    }
    return fetch(request).then(function (response) {
      if (response && response.ok && response.type !== 'opaque') {
        var copy = response.clone();
        caches.open(CACHE_NAME).then(function (cache) {
          cache.put(request, copy);
        });
      }
      return response;
    }).catch(function () {
      if (request.mode === 'navigate') return caches.match('/index.html');
      throw new Error('Network unavailable and resource not cached');
    });
  });
}

/** Remove GridSight shell caches that do not match the current version. */
function cleanOldCaches() {
  return caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (key) {
      if (key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME) {
        return caches.delete(key);
      }
      return Promise.resolve(false);
    }));
  });
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    precacheAppShell().then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    cleanOldCaches().then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  event.respondWith(handleFetch(event.request));
});
// Preserve main's explicit activation message for waiting workers.
self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
