/*
 * GridSight service worker — offline workbook cache (US0088).
 *
 * This worker extends the app-shell worker (public/service-worker.js) with a
 * workbook cache for the last opened workbook:
 *
 *   - fetch: intercepts GET/PUT /api/workbooks/:id requests.
 *       * online  -> fetch from the network, clone the response into the
 *                    versioned Cache API and ask the page to store the
 *                    workbook JSON in IndexedDB (via postMessage).
 *       * offline -> ask the page for the workbook JSON from IndexedDB (via
 *                    postMessage) and serve it, telling the page to show the
 *                    offline indicator.
 *   - message: accepts "sync-workbook" requests from the page and merges the
 *               pending offline changes into the server copy.
 *
 * The service worker has no page context, so IndexedDB access is delegated to
 * the client through postMessage (the client owns src/offline/workbook-cache.mjs).
 *
 * Register with: navigator.serviceWorker.register('/sw.mjs', { type: 'module' })
 */

import { OFFLINE_MESSAGE, OFFLINE_BANNER_ID } from './js/offline-indicator.mjs';

/** Cache version — bumped from the app-shell release (gridsight-v1). */
export const CACHE_VERSION = 'gridsight-v2';

/** Prefix of the workbook cache; stale versions are removed on activate. */
export const CACHE_PREFIX = 'gridsight-workbook-';

/** Name of the versioned workbook cache. */
export const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

/** Route pattern handled by this worker: /api/workbooks/:id */
export const WORKBOOK_API_PATTERN = /^\/api\/workbooks\/([^/?#]+)$/;

/** Message types exchanged with the page. */
export const MESSAGE_TYPES = Object.freeze({
  CACHE_WORKBOOK: 'cache-workbook',
  GET_WORKBOOK: 'get-workbook',
  SAVE_WORKBOOK: 'save-workbook',
  GET_PENDING_CHANGES: 'get-pending-changes',
  SYNC_WORKBOOK: 'sync-workbook',
  OFFLINE_READY: 'offline-ready',
  OFFLINE_INDICATOR: 'offline-indicator',
  CLIENT_RESPONSE: 'client-response',
});

/**
 * Extract the workbook id from a request URL.
 * @param {string|URL} url
 * @returns {string|null} the workbook id, or null when the URL is not a workbook route
 */
export function parseWorkbookId(url) {
  let pathname;
  try {
    pathname = new URL(url, 'http://localhost').pathname;
  } catch {
    return null;
  }
  const match = WORKBOOK_API_PATTERN.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Merge pending offline cell changes into a workbook.
 * @param {object} workbook - the server (or cached) workbook
 * @param {{cells?: Array<{sheet?: string, cell: string, value: *}>}|Array} changes
 * @returns {object} a new workbook with the changes applied
 */
export function mergeWorkbook(workbook, changes) {
  const merged = JSON.parse(JSON.stringify(workbook ?? {}));
  const cells = Array.isArray(changes) ? changes : changes?.cells ?? [];
  if (!merged.sheets || !Array.isArray(merged.sheets)) merged.sheets = [];
  if (merged.sheets.length === 0) merged.sheets.push({ name: 'Sheet1', data: [] });

  for (const change of cells) {
    if (!change || typeof change.cell !== 'string') continue;
    const sheetName = change.sheet ?? merged.sheets[0].name;
    let sheet = merged.sheets.find((entry) => entry && entry.name === sheetName);
    if (!sheet) {
      sheet = { name: sheetName, data: [] };
      merged.sheets.push(sheet);
    }
    if (!Array.isArray(sheet.data)) sheet.data = [];
    const existing = sheet.data.find((entry) => entry && entry.cell === change.cell);
    if (existing) existing.value = change.value;
    else sheet.data.push({ cell: change.cell, value: change.value });
  }
  return merged;
}

/**
 * Bridge between the service worker and the page: request/response over
 * postMessage plus fire-and-forget notifications.
 *
 * @param {{matchAll: Function}} clients - the ServiceWorker.clients object
 * @param {number} [timeoutMs] - how long to wait for a client response
 */
export function createClientBridge(clients, timeoutMs = 2000) {
  const pending = new Map();
  let counter = 0;

  async function listClients() {
    if (!clients || typeof clients.matchAll !== 'function') return [];
    const list = await clients.matchAll({ includeUncontrolled: true, type: 'window' });
    return Array.isArray(list) ? list : [];
  }

  /** Resolve a pending request when the page answers. */
  function handleMessage(event) {
    const data = event?.data;
    if (!data || data.type !== MESSAGE_TYPES.CLIENT_RESPONSE) return false;
    const entry = pending.get(data.requestId);
    if (!entry) return false;
    pending.delete(data.requestId);
    clearTimeout(entry.timer);
    if (data.ok) entry.resolve(data.data);
    else entry.reject(new Error(data.error || 'client request failed'));
    return true;
  }

  /**
   * Ask the page for data and wait for its answer.
   * @param {string} type - message type
   * @param {object} [payload]
   * @returns {Promise<*>}
   */
  function request(type, payload = {}) {
    return listClients().then((list) => {
      if (list.length === 0) throw new Error(`No client available to handle "${type}"`);
      counter += 1;
      const requestId = `gridsight-request-${counter}`;
      const promise = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (pending.delete(requestId)) reject(new Error(`Timed out waiting for client response: ${type}`));
        }, timeoutMs);
        pending.set(requestId, { resolve, reject, timer });
      });
      for (const client of list) {
        client.postMessage({ type, requestId, payload });
      }
      return promise;
    });
  }

  /**
   * Send a notification to every controlled page.
   * @param {string} type
   * @param {object} [payload]
   * @returns {Promise<number>} number of pages notified
   */
  async function notify(type, payload = {}) {
    const list = await listClients();
    for (const client of list) client.postMessage({ type, payload });
    return list.length;
  }

  return { request, notify, handleMessage, listClients };
}

/**
 * Create the workbook cache controller used by the fetch/message handlers.
 *
 * @param {object} [options]
 * @param {Function} [options.fetch] - fetch implementation
 * @param {object} [options.caches] - CacheStorage implementation
 * @param {object} [options.clients] - ServiceWorker.clients implementation
 * @param {object} [options.bridge] - pre-built client bridge
 * @param {string} [options.cacheName]
 * @param {string} [options.cacheVersion]
 */
export function createWorkbookCacheController(options = {}) {
  const fetchImpl = options.fetch ?? ((...args) => globalThis.fetch(...args));
  const cachesImpl = options.caches ?? globalThis.caches;
  const bridge = options.bridge ?? createClientBridge(options.clients);
  const cacheName = options.cacheName ?? CACHE_NAME;
  const cacheVersion = options.cacheVersion ?? CACHE_VERSION;

  /** Store the workbook JSON in the Cache API and ask the page to keep IndexedDB in sync. */
  async function cacheWorkbook(id, request, response) {
    const copy = response.clone();
    let workbook = null;
    try {
      workbook = await copy.json();
    } catch {
      workbook = null;
    }
    if (workbook !== null) {
      if (cachesImpl) {
        const cache = await cachesImpl.open(cacheName);
        await cache.put(request.url, response.clone());
      }
      await bridge.notify(MESSAGE_TYPES.CACHE_WORKBOOK, { id, workbook });
      await bridge.notify(MESSAGE_TYPES.OFFLINE_READY, { id, cacheVersion });
    }
    return workbook;
  }

  /** Ask the page for the workbook stored in IndexedDB. */
  async function readCachedWorkbook(id) {
    try {
      const workbook = await bridge.request(MESSAGE_TYPES.GET_WORKBOOK, { id });
      return workbook ?? null;
    } catch {
      return null;
    }
  }

  /** Tell the page to show the offline indicator. */
  async function showOfflineIndicator(id) {
    await bridge.notify(MESSAGE_TYPES.OFFLINE_INDICATOR, {
      visible: true,
      message: OFFLINE_MESSAGE,
      bannerId: OFFLINE_BANNER_ID,
      id,
    });
  }

  /** Merge the pending offline changes into the server copy and store the result. */
  async function syncPendingChanges(id, serverWorkbook) {
    let changes = null;
    try {
      changes = await bridge.request(MESSAGE_TYPES.GET_PENDING_CHANGES, { id });
    } catch {
      changes = null;
    }
    const cells = Array.isArray(changes) ? changes : changes?.cells ?? [];
    if (cells.length === 0) return serverWorkbook;
    const merged = mergeWorkbook(serverWorkbook, changes);
    await bridge.notify(MESSAGE_TYPES.SAVE_WORKBOOK, { id, workbook: merged, synced: true });
    await bridge.notify(MESSAGE_TYPES.OFFLINE_READY, { id, cacheVersion });
    return merged;
  }

  /**
   * Handle a workbook API request.
   * @param {Request} request
   * @returns {Promise<Response>}
   */
  async function handleWorkbookRequest(request) {
    const id = parseWorkbookId(request.url);
    if (!id) return fetchImpl(request);

    if (request.method === 'GET') {
      try {
        const response = await fetchImpl(request);
        if (response && response.ok) await cacheWorkbook(id, request, response);
        return response;
      } catch {
        // Offline: serve the workbook from IndexedDB (asked through the page).
        const workbook = await readCachedWorkbook(id);
        if (workbook) {
          await showOfflineIndicator(id);
          return new Response(JSON.stringify(workbook), {
            status: 200,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'x-gridsight-offline': 'true',
            },
          });
        }
        if (cachesImpl) {
          const cached = await cachesImpl.match(request.url);
          if (cached) {
            await showOfflineIndicator(id);
            return cached;
          }
        }
        return new Response(JSON.stringify({ error: 'workbook unavailable offline' }), {
          status: 503,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      }
    }

    if (request.method === 'PUT' || request.method === 'POST' || request.method === 'PATCH') {
      let body = null;
      try {
        body = await request.clone().json();
      } catch {
        body = null;
      }
      try {
        const response = await fetchImpl(request);
        if (response && response.ok) {
          let serverWorkbook = body;
          try {
            serverWorkbook = await response.clone().json();
          } catch {
            serverWorkbook = body;
          }
          if (serverWorkbook) {
            await cacheWorkbook(id, request, response);
            await syncPendingChanges(id, serverWorkbook);
          }
        }
        return response;
      } catch {
        // Offline edit: keep the change in IndexedDB through the page.
        await bridge.notify(MESSAGE_TYPES.SAVE_WORKBOOK, { id, workbook: body, pending: true });
        await showOfflineIndicator(id);
        return new Response(JSON.stringify({ status: 'offline-saved', id }), {
          status: 202,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'x-gridsight-offline': 'true',
          },
        });
      }
    }

    return fetchImpl(request);
  }

  /**
   * Handle a fetch event.
   * @param {Request} request
   * @returns {Promise<Response>}
   */
  async function handleFetch(request) {
    const id = parseWorkbookId(request.url);
    if (!id) return fetchImpl(request);
    return handleWorkbookRequest(request);
  }

  /**
   * Handle a message event coming from the page.
   * @param {MessageEvent} event
   */
  async function handleMessage(event) {
    if (bridge.handleMessage(event)) return;
    const data = event?.data;
    if (!data || data.type !== MESSAGE_TYPES.SYNC_WORKBOOK) return;
    const id = data.payload?.id;
    if (!id) return;
    try {
      const response = await fetchImpl(`/api/workbooks/${encodeURIComponent(id)}`);
      if (response && response.ok) {
        const workbook = await response.clone().json();
        await cacheWorkbook(id, { url: `/api/workbooks/${encodeURIComponent(id)}` }, response);
        await syncPendingChanges(id, workbook);
      }
    } catch {
      // Still offline — the pending changes stay in IndexedDB.
    }
  }

  /** Remove stale workbook caches. */
  async function cleanOldCaches() {
    if (!cachesImpl) return [];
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

  return {
    bridge,
    cacheName,
    cacheVersion,
    handleFetch,
    handleWorkbookRequest,
    handleMessage,
    cacheWorkbook,
    readCachedWorkbook,
    syncPendingChanges,
    showOfflineIndicator,
    cleanOldCaches,
  };
}

/* Wire the controller into the real service worker global scope. */
if (typeof self !== 'undefined' && typeof self.addEventListener === 'function' && typeof self.clients !== 'undefined') {
  const controller = createWorkbookCacheController({
    fetch: (...args) => fetch(...args),
    caches: self.caches,
    clients: self.clients,
  });

  self.addEventListener('install', (event) => {
    event.waitUntil(self.skipWaiting());
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      controller.cleanOldCaches().then(() => self.clients.claim())
    );
  });

  self.addEventListener('fetch', (event) => {
    const id = parseWorkbookId(event.request.url);
    if (!id) return;
    event.respondWith(controller.handleFetch(event.request));
  });

  self.addEventListener('message', (event) => {
    event.waitUntil(controller.handleMessage(event));
  });
}
