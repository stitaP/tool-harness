import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SW_PATH = `${ROOT}public/service-worker.js`;
const MANIFEST_PATH = `${ROOT}public/precache-manifest.json`;
const INDEX_PATH = `${ROOT}public/index.html`;

const ORIGIN = 'http://localhost:4700';

function readManifest() {
  const raw = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  assert.ok(Array.isArray(raw), 'precache manifest must be an array');
  assert.ok(raw.length > 0, 'precache manifest must not be empty');
  for (const url of raw) {
    assert.equal(typeof url, 'string');
    assert.ok(url.startsWith('/'), `precache URL must be root-relative: ${url}`);
  }
  return raw;
}

/** Minimal in-memory Cache/CacheStorage implementation. */
function createCacheStorage() {
  const stores = new Map();

  // Cache keys are absolute URLs in the browser, so normalise relative
  // manifest entries against the service worker origin.
  const normalize = key =>
    typeof key === 'string' && key.startsWith('/') ? `${ORIGIN}${key}` : key;

  function makeCache(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    const entries = stores.get(name);
    return {
      name,
      async addAll(urls) {
        for (const url of urls) {
          entries.set(normalize(url), new Response(`cached:${url}`, { status: 200 }));
        }
      },
      async put(request, response) {
        const key = normalize(typeof request === 'string' ? request : request.url);
        entries.set(key, response);
      },
      async match(request) {
        const key = normalize(typeof request === 'string' ? request : request.url);
        return entries.get(key) ?? null;
      },
      async keys() {
        return [...entries.keys()];
      },
    };
  }

  return {
    stores,
    async open(name) {
      return makeCache(name);
    },
    async match(request) {
      const key = normalize(typeof request === 'string' ? request : request.url);
      for (const entries of stores.values()) {
        if (entries.has(key)) return entries.get(key);
      }
      return undefined;
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
  };
}

/**
 * Load public/service-worker.js in a sandbox that emulates the browser
 * service-worker global scope.
 */
function loadServiceWorker({ manifest = readManifest(), network = new Map() } = {}) {
  const source = readFileSync(SW_PATH, 'utf8');
  const listeners = new Map();
  const caches = createCacheStorage();
  const fetchCalls = [];

  const fetchImpl = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    fetchCalls.push(url);
    if (url === '/precache-manifest.json') {
      return new Response(JSON.stringify(manifest), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (network.has(url)) {
      return network.get(url);
    }
    return new Response(`network:${url}`, { status: 200 });
  };

  const self = {
    location: new URL(`${ORIGIN}/service-worker.js`),
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
    skipWaiting: async () => 'skipped',
    clients: { claim: async () => 'claimed' },
  };

  const context = vm.createContext({
    self,
    caches,
    fetch: fetchImpl,
    URL,
    Request,
    Response,
    console,
    Promise,
    Array,
    Error,
    JSON,
  });
  context.globalThis = context;
  vm.runInContext(source, context, { filename: SW_PATH });

  const dispatch = async (type, event) => {
    const handler = listeners.get(type);
    assert.ok(handler, `service worker must handle the "${type}" event`);
    const waitUntilPromises = [];
    let responsePromise;
    const evt = {
      request: event?.request,
      waitUntil(promise) {
        waitUntilPromises.push(promise);
      },
      respondWith(promise) {
        responsePromise = promise;
      },
    };
    handler(evt);
    await Promise.all(waitUntilPromises);
    if (responsePromise) return responsePromise;
    return undefined;
  };

  return { self, caches, listeners, dispatch, fetchCalls, manifest };
}

test('precache manifest lists the app shell (html, manifest, icons)', () => {
  const manifest = readManifest();
  assert.ok(manifest.includes('/index.html'), 'index.html must be precached');
  assert.ok(manifest.includes('/manifest.json'), 'manifest.json must be precached');
  assert.ok(
    manifest.some(url => url.includes('icon-192.png')),
    'the 192px icon must be precached'
  );
  assert.ok(
    manifest.some(url => url.includes('icon-512.png')),
    'the 512px icon must be precached'
  );
});

test('install event caches all declared URLs from the precache manifest', async () => {
  const sw = loadServiceWorker();
  await sw.dispatch('install');

  const cacheNames = await sw.caches.keys();
  assert.equal(cacheNames.length, 1, 'install must open exactly one versioned cache');
  const cacheName = cacheNames[0];
  assert.match(cacheName, /^gridsight-shell-/, 'cache name must be versioned');

  const cached = await sw.caches.stores.get(cacheName);
  for (const url of sw.manifest) {
    assert.ok(cached.has(`${ORIGIN}${url}`), `install must cache ${url}`);
  }
});

test('fetch event returns the cached response for cached URLs', async () => {
  const sw = loadServiceWorker();
  await sw.dispatch('install');

  const request = new Request(`${ORIGIN}/index.html`);
  const response = await sw.dispatch('fetch', { request });
  const body = await response.text();
  assert.equal(body, 'cached:/index.html');
  assert.ok(
    !sw.fetchCalls.includes(`${ORIGIN}/index.html`),
    'a cached URL must not hit the network'
  );
});

test('fetch event falls back to the network and caches same-origin GET responses', async () => {
  const sw = loadServiceWorker();
  await sw.dispatch('install');

  const request = new Request(`${ORIGIN}/api/health`);
  const response = await sw.dispatch('fetch', { request });
  assert.equal(await response.text(), `network:${ORIGIN}/api/health`);

  const cacheName = (await sw.caches.keys())[0];
  const cached = await sw.caches.stores.get(cacheName);
  assert.ok(cached.has(`${ORIGIN}/api/health`), 'same-origin GET responses must be cached');
});

test('fetch event does not intercept cross-origin or non-GET requests', async () => {
  const sw = loadServiceWorker();
  await sw.dispatch('install');

  const post = new Request(`${ORIGIN}/api/workbooks`, { method: 'POST' });
  const response = await sw.dispatch('fetch', { request: post });
  assert.equal(await response.text(), `network:${ORIGIN}/api/workbooks`);

  const cacheName = (await sw.caches.keys())[0];
  const cached = await sw.caches.stores.get(cacheName);
  assert.ok(!cached.has(`${ORIGIN}/api/workbooks`), 'POST responses must not be cached');
});

test('activate event removes stale caches', async () => {
  const sw = loadServiceWorker();
  await sw.dispatch('install');

  const current = (await sw.caches.keys())[0];
  await sw.caches.open('gridsight-shell-gridsight-v0');
  await sw.caches.open('some-other-app-cache');

  await sw.dispatch('activate');

  const keys = await sw.caches.keys();
  assert.ok(keys.includes(current), 'the current cache must survive activation');
  assert.ok(!keys.includes('gridsight-shell-gridsight-v0'), 'stale GridSight cache must be deleted');
  assert.ok(keys.includes('some-other-app-cache'), 'unrelated caches must not be deleted');
});

test('changing the cache version deletes the old cache on activate', async () => {
  const sw = loadServiceWorker();
  await sw.dispatch('install');
  const oldCache = (await sw.caches.keys())[0];

  // Simulate a new release: the worker is re-evaluated with a different version.
  const source = readFileSync(SW_PATH, 'utf8').replace(
    /var CACHE_VERSION = '[^']*'/,
    "var CACHE_VERSION = 'gridsight-v2'"
  );
  const listeners = new Map();
  const caches = sw.caches;
  const self = {
    location: new URL(`${ORIGIN}/service-worker.js`),
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
    skipWaiting: async () => 'skipped',
    clients: { claim: async () => 'claimed' },
  };
  const context = vm.createContext({
    self,
    caches,
    fetch: async (input) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === '/precache-manifest.json') {
        return new Response(JSON.stringify(sw.manifest), { status: 200 });
      }
      return new Response(`network:${url}`, { status: 200 });
    },
    URL,
    Request,
    Response,
    console,
    Promise,
    Array,
    Error,
    JSON,
  });
  context.globalThis = context;
  vm.runInContext(source, context, { filename: SW_PATH });

  const dispatch = async (type, event) => {
    const handler = listeners.get(type);
    assert.ok(handler, `service worker must handle the "${type}" event`);
    const promises = [];
    let responsePromise;
    handler({
      request: event?.request,
      waitUntil: p => promises.push(p),
      respondWith: p => { responsePromise = p; },
    });
    await Promise.all(promises);
    if (responsePromise) return responsePromise;
    return undefined;
  };

  await dispatch('install');
  await dispatch('activate');

  const keys = await sw.caches.keys();
  assert.ok(!keys.includes(oldCache), 'the old version cache must be deleted');
  assert.ok(keys.includes('gridsight-shell-gridsight-v2'), 'the new version cache must exist');
});

test('index.html registers the service worker', () => {
  const html = readFileSync(INDEX_PATH, 'utf8');
  assert.match(html, /navigator\.serviceWorker\.register\(['"]\/service-worker\.js['"]\)/);
});
