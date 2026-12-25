/*
 * US0363: PWA manifest and service worker tests.
 *
 * Checks the acceptance criteria of the card:
 *   - manifest.webmanifest is valid JSON with the required fields
 *   - the service worker registers without console errors
 *   - the app shell is cached on install and served from the cache offline
 *   - API routes are network-first
 *   - the icon setup script produces real 192x192 / 512x512 PNGs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

const MANIFEST_PATH = path.join(PUBLIC_DIR, 'manifest.webmanifest');
const SW_PATH = path.join(PUBLIC_DIR, 'sw.js');
const APP_PATH = path.join(PUBLIC_DIR, 'app.js');
const INDEX_PATH = path.join(PUBLIC_DIR, 'index.html');

/** Minimal in-memory CacheStorage used to drive the service worker. */
function createFakeCaches() {
  const stores = new Map();
  const BASE = 'http://localhost';

  // The real Cache API resolves relative URLs against the worker's origin.
  const keyOf = (request) => {
    const raw = typeof request === 'string' ? request : request.url;
    try {
      return new URL(raw, BASE).href;
    } catch {
      return raw;
    }
  };

  function cacheFor(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  }

  return {
    stores,
    async open(name) {
      const store = cacheFor(name);
      return {
        async put(request, response) {
          store.set(keyOf(request), response);
        },
        async match(request) {
          return store.get(keyOf(request)) ?? undefined;
        },
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
    async match(request) {
      const key = keyOf(request);
      for (const store of stores.values()) {
        if (store.has(key)) return store.get(key);
      }
      return undefined;
    },
  };
}

/** Load public/sw.js into a sandbox with a fake service-worker global scope. */
async function loadServiceWorker({ fetchImpl } = {}) {
  const source = await readFile(SW_PATH, 'utf8');
  const cachesImpl = createFakeCaches();
  const listeners = new Map();
  const errors = [];

  const self = {
    caches: cachesImpl,
    clients: { claim: async () => true },
    skipWaiting: async () => true,
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
  };

  const sandbox = {
    self,
    globalThis: undefined,
    fetch: fetchImpl ?? (async () => new Response('network', { status: 200 })),
    Response,
    Request,
    URL,
    console: {
      error: (...args) => errors.push(args.join(' ')),
      warn: () => {},
      log: () => {},
    },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: SW_PATH });

  return {
    api: sandbox.QuillDeckSW,
    self,
    listeners,
    caches: cachesImpl,
    errors,
    sandbox,
  };
}

test('manifest.webmanifest is valid JSON with the required fields', async () => {
  const raw = await readFile(MANIFEST_PATH, 'utf8');
  const manifest = JSON.parse(raw);

  assert.equal(manifest.name, 'QuillDeck');
  assert.equal(typeof manifest.short_name, 'string');
  assert.ok(manifest.short_name.length > 0);
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.match(manifest.theme_color, /^#[0-9a-fA-F]{6}$/);
  assert.match(manifest.background_color, /^#[0-9a-fA-F]{6}$/);

  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  const sizes = manifest.icons.map((icon) => icon.sizes);
  assert.ok(sizes.includes('192x192'));
  assert.ok(sizes.includes('512x512'));
  for (const icon of manifest.icons) {
    assert.equal(icon.type, 'image/png');
    assert.ok(icon.src.startsWith('/'));
  }
});

test('the manifest icons exist on disk as real PNG files', async () => {
  for (const size of [192, 512]) {
    const file = path.join(PUBLIC_DIR, 'icons', `icon-${size}.png`);
    assert.ok(existsSync(file), `${file} is missing`);
    const bytes = await readFile(file);
    assert.deepEqual(
      [...bytes.subarray(0, 8)],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      `${file} is not a PNG`,
    );
    assert.equal(bytes.readUInt32BE(16), size, `${file} has the wrong width`);
    assert.equal(bytes.readUInt32BE(20), size, `${file} has the wrong height`);
  }
});

test('the icon setup script regenerates the icons deterministically', async () => {
  const { generatePlaceholderPng, setupIcons, ICON_SIZES } = await import(
    path.join(ROOT, 'scripts', 'setup-icons.mjs')
  );
  assert.deepEqual(ICON_SIZES, [192, 512]);

  const png = generatePlaceholderPng(192);
  assert.deepEqual(
    [...png.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  );
  assert.equal(png.readUInt32BE(16), 192);

  const outDir = await mkdtemp(path.join(os.tmpdir(), 'quilldeck-icons-'));
  try {
    const written = await setupIcons({ outDir });
    assert.equal(written.length, 2);
    for (const item of written) {
      assert.ok(existsSync(item.path));
      assert.equal(item.mode, 'placeholder');
    }
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('the app shell registers the service worker', async () => {
  const source = await readFile(APP_PATH, 'utf8');
  assert.match(
    source,
    /navigator\.serviceWorker\.register\(['"]\/sw\.js['"]\)/,
  );

  const { registerServiceWorker } = await import(
    path.join(PUBLIC_DIR, 'app.js')
  );
  const calls = [];
  const fakeNavigator = {
    serviceWorker: {
      register(url) {
        calls.push(url);
        return Promise.resolve({ scope: '/' });
      },
    },
  };
  const registration = await registerServiceWorker({
    navigator: fakeNavigator,
  });
  assert.deepEqual(calls, ['/sw.js']);
  assert.ok(registration);

  // No service worker support must not throw.
  const none = await registerServiceWorker({ navigator: {} });
  assert.equal(none, null);
});

test('the HTML shell links the manifest and loads the registration script', async () => {
  const html = await readFile(INDEX_PATH, 'utf8');
  assert.match(html, /rel="manifest"[^>]*href="\/manifest\.webmanifest"/);
  assert.match(html, /src="\/app\.js"/);
});

test('the service worker loads without console errors and exposes its cache API', async () => {
  const { api, errors } = await loadServiceWorker();
  assert.deepEqual(errors, []);
  assert.equal(api.CACHE_NAME, 'quilldeck-shell-quilldeck-v1');
  assert.ok(api.STATIC_ASSETS.includes('/index.html'));
  assert.ok(api.STATIC_ASSETS.includes('/manifest.webmanifest'));
  assert.ok(api.STATIC_ASSETS.includes('/app.js'));
});

test('install caches the static app shell', async () => {
  const fetched = [];
  const { api, caches } = await loadServiceWorker({
    fetchImpl: async (request) => {
      const url = typeof request === 'string' ? request : request.url;
      fetched.push(url);
      return new Response(`body of ${url}`, { status: 200 });
    },
  });

  const cached = await api.cacheStaticAssets(caches);
  assert.ok(cached.includes('/index.html'));
  assert.ok(cached.includes('/manifest.webmanifest'));
  assert.ok(cached.includes('/app.js'));
  assert.ok(fetched.includes('/index.html'));

  const shell = await caches
    .open(api.CACHE_NAME)
    .then((c) => c.match('/index.html'));
  assert.ok(shell, 'the shell was not cached');
  assert.equal(await shell.text(), 'body of /index.html');
});

test('offline reload serves the cached app shell (cache-first)', async () => {
  const { api, caches } = await loadServiceWorker({
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });

  // Seed the cache as the install step would.
  await caches
    .open(api.CACHE_NAME)
    .then((cache) =>
      cache.put(
        '/index.html',
        new Response('<html>QuillDeck</html>', { status: 200 }),
      ),
    );

  const response = await api.handleFetch(
    new Request('http://localhost/index.html'),
    {
      fetchImpl: async () => {
        throw new Error('offline');
      },
      cachesImpl: caches,
    },
  );
  assert.equal(response.status, 200);
  assert.match(await response.text(), /QuillDeck/);
});

test('static assets are served from the cache without hitting the network', async () => {
  let networkCalls = 0;
  const { api, caches } = await loadServiceWorker({
    fetchImpl: async () => {
      networkCalls += 1;
      return new Response('network', { status: 200 });
    },
  });
  await caches
    .open(api.CACHE_NAME)
    .then((cache) =>
      cache.put('/app.js', new Response('cached app', { status: 200 })),
    );

  const response = await api.handleFetch(
    new Request('http://localhost/app.js'),
    {
      fetchImpl: async () => {
        networkCalls += 1;
        return new Response('network', { status: 200 });
      },
      cachesImpl: caches,
    },
  );
  assert.equal(await response.text(), 'cached app');
  assert.equal(networkCalls, 0);
});

test('API routes are network-first and fall back to the cache when offline', async () => {
  const { api, caches } = await loadServiceWorker({
    fetchImpl: async () => new Response('fresh api', { status: 200 }),
  });

  assert.equal(api.isApiRequest('http://localhost/api/files'), true);
  assert.equal(api.isApiRequest('http://localhost/app.js'), false);

  const online = await api.handleFetch(
    new Request('http://localhost/api/files'),
    {
      fetchImpl: async () => new Response('fresh api', { status: 200 }),
      cachesImpl: caches,
    },
  );
  assert.equal(await online.text(), 'fresh api');

  const offline = await api.handleFetch(
    new Request('http://localhost/api/files'),
    {
      fetchImpl: async () => {
        throw new Error('offline');
      },
      cachesImpl: caches,
    },
  );
  assert.equal(offline.status, 200);
  assert.equal(await offline.text(), 'fresh api');
});

test('activate removes stale QuillDeck caches', async () => {
  const { api, caches } = await loadServiceWorker();
  await caches.open('quilldeck-shell-quilldeck-v0');
  await caches.open(api.CACHE_NAME);
  await caches.open('unrelated-cache');

  const removed = await api.cleanOldCaches(caches);
  assert.deepEqual([...removed], ['quilldeck-shell-quilldeck-v0']);
  const keys = await caches.keys();
  assert.ok(keys.includes(api.CACHE_NAME));
  assert.ok(keys.includes('unrelated-cache'));
});
