// US0256: PortalForge app-shell worker, adapted from GridSight public/sw.mjs (US0088).
// Keeps its versioned cache controller, stale-cache cleanup and immediate activation.
export const CACHE_VERSION = 'v1';
export const CACHE_PREFIX = 'portalforge-static-';
export const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
export const STATIC_ASSETS = Object.freeze([
  '/', '/index.html', '/manifest.json', '/shared/styles.css',
  '/shared/suite-menu.mjs', '/shared/offline-indicator.mjs',
  '/portal/', '/portal/index.html', '/portal/main.mjs',
  '/vid/', '/vid/index.html', '/vid/main.mjs',
  '/img/', '/img/index.html', '/img/main.mjs',
  '/ai/', '/ai/index.html', '/ai/main.mjs',
  '/icons/icon-192.png', '/icons/icon-512.png',
]);

export function createAppShellController(options = {}) {
  const fetchImpl = options.fetch ?? ((...args) => globalThis.fetch(...args));
  const cachesImpl = options.caches ?? globalThis.caches;
  const cacheName = options.cacheName ?? CACHE_NAME;

  async function install() {
    const cache = await cachesImpl.open(cacheName);
    await cache.addAll(STATIC_ASSETS);
  }

  async function cleanOldCaches() {
    const keys = await cachesImpl.keys();
    const removed = [];
    for (const key of keys) {
      if (key.startsWith(CACHE_PREFIX) && key !== cacheName) {
        await cachesImpl.delete(key);
        removed.push(key);
      }
    }
    return removed;
  }

  async function networkFirst(request) {
    const cache = await cachesImpl.open(cacheName);
    try {
      const response = await fetchImpl(request);
      if (response?.ok) await cache.put(request, response.clone());
      return response;
    } catch {
      const cached = await cache.match(request);
      if (cached) return cached;
      return new Response(JSON.stringify({ error: 'Unavailable offline' }), {
        status: 503,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }
  }

  async function cacheFirst(request) {
    const cache = await cachesImpl.open(cacheName);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetchImpl(request);
    if (response?.ok) await cache.put(request, response.clone());
    return response;
  }

  async function handleFetch(request) {
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== new URL(options.origin ?? 'http://localhost').origin) {
      return fetchImpl(request);
    }
    if (url.pathname.startsWith('/api/')) return networkFirst(request);
    if (request.mode === 'navigate') {
      const cache = await cachesImpl.open(cacheName);
      try {
        const response = await fetchImpl(request);
        if (response?.ok) await cache.put(request, response.clone());
        return response;
      } catch {
        return (await cache.match(request)) || (await cache.match('/index.html')) || Response.error();
      }
    }
    return cacheFirst(request);
  }

  return { cacheName, install, cleanOldCaches, networkFirst, cacheFirst, handleFetch };
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function' && self.caches) {
  const controller = createAppShellController({ caches: self.caches, origin: self.location.origin });
  self.addEventListener('install', (event) => {
    event.waitUntil(controller.install().then(() => self.skipWaiting()));
  });
  self.addEventListener('activate', (event) => {
    event.waitUntil(controller.cleanOldCaches().then(() => self.clients.claim()));
  });
  self.addEventListener('fetch', (event) => {
    event.respondWith(controller.handleFetch(event.request));
  });
}
