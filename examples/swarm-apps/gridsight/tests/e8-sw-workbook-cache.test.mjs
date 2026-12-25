import assert from 'node:assert/strict';
import { test } from 'node:test';

// Minimal IndexedDB implementation with asynchronous requests and transactions.
// It exercises the native API contract used by the browser module in Node.
class FakeIndexedDB {
  constructor() {
    this.databases = new Map();
  }

  open(name, version) {
    const request = {};
    queueMicrotask(() => {
      let db = this.databases.get(name);
      const isNew = !db;
      if (isNew) {
        const stores = new Map();
        db = {
          version,
          stores,
          objectStoreNames: { contains: (store) => stores.has(store) },
          createObjectStore(store) {
            stores.set(store, new Map());
            return this.transaction(store, 'readwrite').objectStore(store);
          },
          transaction(store) {
            const operations = [];
            const transaction = {
              objectStore() {
                const operation = (method, ...args) => {
                  const request = {};
                  operations.push({ request, run: () => stores.get(store)[method](...args) });
                  return request;
                };
                return {
                  get: (key) => operation('get', key),
                  put: (value, key) => operation('set', key, value),
                  delete: (key) => operation('delete', key),
                };
              },
            };
            queueMicrotask(() => {
              try {
                for (const { request, run } of operations) {
                  request.result = run();
                  request.onsuccess?.();
                }
                transaction.oncomplete?.();
              } catch (error) {
                transaction.error = error;
                transaction.onerror?.();
              }
            });
            return transaction;
          },
          close() {},
        };
        this.databases.set(name, db);
      }
      request.result = db;
      if (isNew) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }
}

globalThis.indexedDB = new FakeIndexedDB();

const {
  CACHE_NAME,
  CACHE_PREFIX,
  CACHE_VERSION,
  MESSAGE_TYPES,
  WORKBOOK_API_PATTERN,
  createClientBridge,
  createWorkbookCacheController,
  mergeWorkbook,
  parseWorkbookId,
} = await import('../public/sw.mjs');

const { getWorkbook, saveWorkbook } = await import('../src/offline/workbook-cache.mjs');
const { OFFLINE_BANNER_ID, OFFLINE_MESSAGE } = await import('../public/js/offline-indicator.mjs');

const ORIGIN = 'http://localhost:4700';

/** In-memory CacheStorage implementation. */
function createCacheStorage() {
  const stores = new Map();
  const normalize = (key) => (typeof key === 'string' && key.startsWith('/') ? `${ORIGIN}${key}` : key);

  function makeCache(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    const entries = stores.get(name);
    return {
      name,
      async addAll(urls) {
        for (const url of urls) entries.set(normalize(url), new Response(`cached:${url}`, { status: 200 }));
      },
      async put(request, response) {
        entries.set(normalize(typeof request === 'string' ? request : request.url), response);
      },
      async match(request) {
        return entries.get(normalize(typeof request === 'string' ? request : request.url)) ?? null;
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
      for (const entries of stores.values()) if (entries.has(key)) return entries.get(key);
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
 * A page-side client that owns the IndexedDB workbook cache. It answers the
 * service worker's postMessage requests exactly like the browser page would.
 */
function createPageClient() {
  const pendingChanges = new Map();
  const notifications = [];

  const client = {
    postMessage(message) {
      notifications.push(message);
      if (message.type === MESSAGE_TYPES.GET_WORKBOOK) {
        void getWorkbook(message.payload.id).then((workbook) => {
          client.onMessage({
            data: { type: MESSAGE_TYPES.CLIENT_RESPONSE, requestId: message.requestId, ok: true, data: workbook },
          });
        });
      } else if (message.type === MESSAGE_TYPES.GET_PENDING_CHANGES) {
        client.onMessage({
          data: {
            type: MESSAGE_TYPES.CLIENT_RESPONSE,
            requestId: message.requestId,
            ok: true,
            data: { cells: pendingChanges.get(message.payload.id) ?? [] },
          },
        });
      } else if (message.type === MESSAGE_TYPES.CACHE_WORKBOOK) {
        // The page keeps the last opened workbook in IndexedDB.
        void saveWorkbook(message.payload.id, message.payload.workbook);
      } else if (message.type === MESSAGE_TYPES.SAVE_WORKBOOK) {
        const { id, workbook } = message.payload;
        void saveWorkbook(id, workbook).then(() => {
          if (message.payload.pending) {
            const cells = pendingChanges.get(id) ?? [];
            pendingChanges.set(id, cells);
          }
        });
      }
    },
    onMessage() {},
  };

  return {
    client,
    notifications,
    pendingChanges,
    /** Record an offline edit so the next sync can merge it. */
    addPendingChange(id, change) {
      const cells = pendingChanges.get(id) ?? [];
      cells.push(change);
      pendingChanges.set(id, cells);
    },
  };
}

/** Build a controller wired to a fake network, fake caches and a fake page. */
function setup({ online = true, workbook } = {}) {
  const caches = createCacheStorage();
  const page = createPageClient();
  const notifications = [];
  const clients = {
    async matchAll() {
      return [page.client];
    },
  };

  const networkCalls = [];
  const fetchImpl = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    networkCalls.push(url);
    if (!online) throw new TypeError('Failed to fetch');
    if (url.includes('/api/workbooks/')) {
      return new Response(JSON.stringify(workbook), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(`network:${url}`, { status: 200 });
  };

  const bridge = createClientBridge(clients, 1000);
  const controller = createWorkbookCacheController({
    fetch: fetchImpl,
    caches,
    clients,
    bridge,
  });

  // The page receives the worker's notifications.
  page.client.onMessage = (event) => {
    notifications.push(event.data);
    bridge.handleMessage(event);
  };

  return { caches, page, notifications, networkCalls, controller, bridge };
}

const WORKBOOK = {
  id: 'book-1',
  name: 'Offline book',
  sheets: [{ name: 'Sheet1', data: [{ cell: 'A1', value: 'hello' }] }],
  activeSheetIndex: 0,
};

test('parseWorkbookId recognises /api/workbooks/:id and ignores other routes', () => {
  assert.equal(parseWorkbookId(`${ORIGIN}/api/workbooks/book-1`), 'book-1');
  assert.equal(parseWorkbookId('/api/workbooks/book%201'), 'book 1');
  assert.equal(parseWorkbookId(`${ORIGIN}/api/workbooks`), null);
  assert.equal(parseWorkbookId(`${ORIGIN}/api/workbooks/book-1/comments`), null);
  assert.ok(WORKBOOK_API_PATTERN.test('/api/workbooks/abc'));
});

test('online GET caches the workbook in IndexedDB and announces offline-ready', async () => {
  const { controller, page, notifications } = setup({ online: true, workbook: WORKBOOK });

  const request = new Request(`${ORIGIN}/api/workbooks/book-1`);
  const response = await controller.handleFetch(request);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), WORKBOOK);

  // The page stored the workbook in IndexedDB (real saveWorkbook/getWorkbook).
  const stored = await getWorkbook('book-1');
  assert.deepEqual(stored, WORKBOOK);

  const ready = page.notifications.find((n) => n.type === MESSAGE_TYPES.OFFLINE_READY);
  assert.ok(ready, 'the worker must announce offline-ready');
  assert.equal(ready.payload.id, 'book-1');
  assert.equal(ready.payload.cacheVersion, CACHE_VERSION);
});

test('offline GET serves the workbook from the IndexedDB cache and shows the offline indicator', async () => {
  const online = setup({ online: true, workbook: WORKBOOK });
  await online.controller.handleFetch(new Request(`${ORIGIN}/api/workbooks/book-1`));

  // The browser goes offline and the page reloads.
  const offline = setup({ online: false, workbook: WORKBOOK });
  // The same IndexedDB database is shared by both "sessions".
  await saveWorkbook('book-1', WORKBOOK);

  const response = await offline.controller.handleFetch(new Request(`${ORIGIN}/api/workbooks/book-1`));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-gridsight-offline'), 'true');
  assert.deepEqual(await response.json(), WORKBOOK);

  const indicator = offline.page.notifications.find((n) => n.type === MESSAGE_TYPES.OFFLINE_INDICATOR);
  assert.ok(indicator, 'the worker must tell the page to show the offline indicator');
  assert.equal(indicator.payload.visible, true);
  assert.equal(indicator.payload.message, OFFLINE_MESSAGE);
  assert.equal(indicator.payload.bannerId, OFFLINE_BANNER_ID);
});

test('offline edit is persisted to IndexedDB', async () => {
  const offline = setup({ online: false, workbook: WORKBOOK });
  await saveWorkbook('book-1', WORKBOOK);

  const request = new Request(`${ORIGIN}/api/workbooks/book-1`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...WORKBOOK, sheets: [{ name: 'Sheet1', data: [{ cell: 'A1', value: 'edited offline' }] }] }),
  });
  const response = await offline.controller.handleFetch(request);
  assert.equal(response.status, 202);
  assert.equal(response.headers.get('x-gridsight-offline'), 'true');

  const stored = await getWorkbook('book-1');
  assert.equal(stored.sheets[0].data[0].value, 'edited offline');
});

test('online sync merges the pending offline changes into the server workbook', async () => {
  const online = setup({ online: true, workbook: WORKBOOK });
  await saveWorkbook('book-1', WORKBOOK);
  online.page.addPendingChange('book-1', { sheet: 'Sheet1', cell: 'B2', value: 'merged' });

  const merged = await online.controller.syncPendingChanges('book-1', WORKBOOK);
  assert.equal(merged.sheets[0].data.find((cell) => cell.cell === 'B2').value, 'merged');
  // The original server value is untouched.
  assert.equal(merged.sheets[0].data.find((cell) => cell.cell === 'A1').value, 'hello');

  const saved = online.page.notifications.find((n) => n.type === MESSAGE_TYPES.SAVE_WORKBOOK);
  assert.ok(saved, 'the merged workbook must be written back to IndexedDB');
  assert.equal(saved.payload.synced, true);
});

test('mergeWorkbook applies cell changes and creates missing sheets', () => {
  const merged = mergeWorkbook(WORKBOOK, { cells: [{ sheet: 'Sheet2', cell: 'C3', value: 7 }] });
  assert.equal(merged.sheets.length, 2);
  assert.equal(merged.sheets[1].name, 'Sheet2');
  assert.deepEqual(merged.sheets[1].data, [{ cell: 'C3', value: 7 }]);
  // The source workbook is not mutated.
  assert.equal(WORKBOOK.sheets.length, 1);
});

test('cache version is bumped and stale workbook caches are removed on activate', async () => {
  assert.equal(CACHE_VERSION, 'gridsight-v2');
  assert.equal(CACHE_NAME, `${CACHE_PREFIX}${CACHE_VERSION}`);

  const { controller, caches } = setup({ online: true, workbook: WORKBOOK });
  await caches.open('gridsight-workbook-gridsight-v1');
  await caches.open('some-other-app-cache');

  const removed = await controller.cleanOldCaches();
  assert.deepEqual(removed, ['gridsight-workbook-gridsight-v1']);

  const keys = await caches.keys();
  assert.ok(!keys.includes('gridsight-workbook-gridsight-v1'), 'the stale cache must be deleted');
  assert.ok(keys.includes('some-other-app-cache'), 'unrelated caches must survive');
});

test('the workbook response is also stored in the versioned Cache API', async () => {
  const { controller, caches } = setup({ online: true, workbook: WORKBOOK });
  await controller.handleFetch(new Request(`${ORIGIN}/api/workbooks/book-1`));

  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(`${ORIGIN}/api/workbooks/book-1`);
  assert.ok(cached, 'the workbook response must be cached');
  assert.deepEqual(await cached.json(), WORKBOOK);
});
