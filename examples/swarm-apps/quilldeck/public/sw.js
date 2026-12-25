/*
 * QuillDeck service worker — PWA app shell + offline caching (US0363).
 *
 * Adapted from the GridSight service worker (gridsight/public/sw.mjs, US0088):
 * the versioned cache constants, the `cleanOldCaches` sweep on activate and
 * the `skipWaiting` + `clients.claim` boot sequence are reused from there.
 * The workbook/IndexedDB bridge of that worker is not needed here, so it is
 * replaced by QuillDeck's own routing:
 *
 *   - API routes (/api/...)  -> network-first: always try the network, fall
 *     back to the cached response when offline.
 *   - static assets          -> cache-first: serve from the Cache API, fetch
 *     and cache on a miss.
 *
 * Register with: navigator.serviceWorker.register('/sw.js')
 */

(function () {
  'use strict';

  /** Cache version — bump on every release to invalidate old caches. */
  var CACHE_VERSION = 'quilldeck-v1';

  /** Prefix of the shell cache; stale versions are removed on activate. */
  var CACHE_PREFIX = 'quilldeck-shell-';

  /** Name of the versioned app-shell cache. */
  var CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

  /** Name of the cache holding the last successful API responses. */
  var API_CACHE_NAME = 'quilldeck-api-' + CACHE_VERSION;

  /** Cache holding saves queued while offline (replayed by background sync). */
  var PENDING_SAVES_CACHE = 'quilldeck-pending-saves';

  /** Background Sync tag used to replay queued saves. */
  var SYNC_TAG = 'quilldeck-sync-saves';

  /** Static assets precached on install (the app shell). */
  var STATIC_ASSETS = [
    '/',
    '/index.html',
    '/app.js',
    '/manifest.webmanifest',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
  ];

  /** Route pattern handled network-first. */
  var API_PATTERN = /^\/api\//;

  /**
   * Is this URL an API route?
   * @param {string|URL} url
   * @returns {boolean}
   */
  function isApiRequest(url) {
    var pathname;
    try {
      pathname = new URL(url, 'http://localhost').pathname;
    } catch (err) {
      return false;
    }
    return API_PATTERN.test(pathname);
  }

  /**
   * Cache-first: serve a static asset from the cache, fetching and caching it
   * on a miss. Navigations fall back to the cached shell when offline.
   * @param {Request} request
   * @param {{fetchImpl?: Function, cachesImpl?: object}} [options]
   * @returns {Promise<Response>}
   */
  function cacheFirst(request, options) {
    var fetchImpl = options.fetchImpl || function () {
      return globalThis.fetch.apply(globalThis, arguments);
    };
    var cachesImpl = options.cachesImpl || null;

    return Promise.resolve()
      .then(function () {
        if (!cachesImpl) return null;
        return cachesImpl.open(CACHE_NAME).then(function (cache) {
          return cache.match(request);
        });
      })
      .then(function (cached) {
        if (cached) return cached;
        return fetchImpl(request).then(function (response) {
          if (response && response.ok && cachesImpl) {
            var copy = response.clone();
            return cachesImpl
              .open(CACHE_NAME)
              .then(function (cache) {
                return cache.put(request, copy);
              })
              .then(function () {
                return response;
              });
          }
          return response;
        });
      })
      .catch(function () {
        if (!cachesImpl) throw new Error('offline and no cache available');
        return cachesImpl.open(CACHE_NAME).then(function (cache) {
          return cache.match('/index.html');
        });
      });
  }

  /**
   * Network-first: always try the network for API routes, cache the response
   * and fall back to the cached copy when the network is unavailable.
   * @param {Request} request
   * @param {{fetchImpl?: Function, cachesImpl?: object}} [options]
   * @returns {Promise<Response>}
   */
  function networkFirst(request, options) {
    var fetchImpl = options.fetchImpl || function () {
      return globalThis.fetch.apply(globalThis, arguments);
    };
    var cachesImpl = options.cachesImpl || null;

    return fetchImpl(request)
      .then(function (response) {
        if (response && response.ok && cachesImpl) {
          var copy = response.clone();
          return cachesImpl
            .open(API_CACHE_NAME)
            .then(function (cache) {
              return cache.put(request, copy);
            })
            .catch(function () {
              /* caching is best-effort */
            })
            .then(function () {
              return response;
            });
        }
        return response;
      })
      .catch(function () {
        if (cachesImpl) {
          return cachesImpl.match(request).then(function (cached) {
            if (cached) return cached;
          });
        }
        return new Response(JSON.stringify({ error: 'offline' }), {
          status: 503,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      });
  }


  /**
   * Stale-while-revalidate: serve the cached copy immediately (if any) while
   * fetching a fresh copy in the background and updating the cache. On a cache
   * miss, wait for the network and cache the response.
   * @param {Request} request
   * @param {{fetchImpl?: Function, cachesImpl?: object}} [options]
   * @returns {Promise<Response>}
   */
  function staleWhileRevalidate(request, options) {
    var fetchImpl = options.fetchImpl || function () {
      return globalThis.fetch.apply(globalThis, arguments);
    };
    var cachesImpl = options.cachesImpl || null;

    function doFetch() {
      return fetchImpl(request).then(function (response) {
        if (response && response.ok && cachesImpl) {
          var copy = response.clone();
          cachesImpl.open(CACHE_NAME).then(function (cache) {
            return cache.put(request, copy);
          }).catch(function () { /* best-effort */ });
        }
        return response;
      });
    }

    if (!cachesImpl) return doFetch();

    return cachesImpl.open(CACHE_NAME).then(function (cache) {
      return cache.match(request).then(function (cached) {
        if (cached) {
          // Background revalidation: refresh the cache on the next macrotask
          // so the cached response is served immediately.
          if (typeof setTimeout === 'function') {
            setTimeout(function () {
              doFetch().catch(function () { /* offline: keep stale copy */ });
            }, 0);
          }
          return cached;
        }
        return doFetch();
      });
    });
  }

  /**
   * Queue a save request for background sync. Stored in the pending-saves
   * cache keyed by a unique id so it can be replayed when connectivity returns.
   * @param {{url: string, method?: string, headers?: object, body?: string}} save
   * @param {{cachesImpl?: object}} [options]
   * @returns {Promise<string>} the queue entry id
   */
  function queuePendingSave(save, options) {
    var cachesImpl = (options && options.cachesImpl) || null;
    var id = 'save-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    if (!cachesImpl) return Promise.resolve(id);
    var record = {
      id: id,
      url: save.url,
      method: save.method || 'POST',
      headers: save.headers || { 'content-type': 'application/json' },
      body: save.body || '',
      queuedAt: Date.now(),
    };
    return cachesImpl.open(PENDING_SAVES_CACHE).then(function (cache) {
      return cache.put(
        '/__pending_save__/' + id,
        new Response(JSON.stringify(record), {
          headers: { 'content-type': 'application/json' },
        })
      );
    }).then(function () { return id; });
  }

  /**
   * Replay every queued save against the network. Successfully replayed
   * entries are removed from the pending-saves cache; failures stay queued.
   * @param {{fetchImpl?: Function, cachesImpl?: object}} [options]
   * @returns {Promise<{replayed: number, remaining: number}>}
   */
  function replayPendingSaves(options) {
    var opts = options || {};
    var fetchImpl = opts.fetchImpl || function () {
      return globalThis.fetch.apply(globalThis, arguments);
    };
    var cachesImpl = opts.cachesImpl || null;
    if (!cachesImpl) return Promise.resolve({ replayed: 0, remaining: 0 });

    return cachesImpl.open(PENDING_SAVES_CACHE).then(function (cache) {
      return cache.keys().then(function (keys) {
        var replayed = 0;
        return keys.reduce(function (chain, key) {
          return chain.then(function () {
            return cache.match(key).then(function (res) {
              if (!res) return null;
              return res.json().then(function (record) {
                return fetchImpl(record.url, {
                  method: record.method,
                  headers: record.headers,
                  body: record.body,
                }).then(function (response) {
                  if (response && response.ok) {
                    replayed += 1;
                    return cache.delete(key);
                  }
                  return null;
                }).catch(function () { return null; });
              });
            });
          });
        }, Promise.resolve()).then(function () {
          return cache.keys().then(function (remainingKeys) {
            return { replayed: replayed, remaining: remainingKeys.length };
          });
        });
      });
    });
  }

  /**
   * Handle a background-sync event: replay queued saves and notify clients.
   * @param {{tag?: string}} event
   * @param {{fetchImpl?: Function, cachesImpl?: object, clientsImpl?: object}} [options]
   */
  function handleSync(event, options) {
    var opts = options || {};
    if (event && event.tag && event.tag !== SYNC_TAG) {
      return Promise.resolve({ replayed: 0, remaining: 0, skipped: true });
    }
    return replayPendingSaves(opts).then(function (result) {
      var clientsImpl = opts.clientsImpl || (typeof self !== 'undefined' ? self.clients : null);
      if (clientsImpl && typeof clientsImpl.matchAll === 'function') {
        return clientsImpl.matchAll({ includeUncontrolled: true }).then(function (clients) {
          clients.forEach(function (client) {
            if (client && typeof client.postMessage === 'function') {
              client.postMessage({ type: 'quilldeck-sync-complete', replayed: result.replayed, remaining: result.remaining });
            }
          });
          return result;
        });
      }
      return result;
    });
  }

  /**
   * Route a fetch event.
   * @param {Request} request
   * @param {{fetchImpl?: Function, cachesImpl?: object}} [options]
   * @returns {Promise<Response>}
   */
  function handleFetch(request, options) {
    var opts = options || {};
    if (isApiRequest(request.url)) return networkFirst(request, opts);
    return staleWhileRevalidate(request, opts);
  }

  /**
   * Precache the static app shell. Individual failures are tolerated so a
   * missing optional asset never breaks the install step.
   * @param {object} cachesImpl
   * @returns {Promise<string[]>} the assets that were cached
   */
  function cacheStaticAssets(cachesImpl) {
    if (!cachesImpl) return Promise.resolve([]);
    var fetchImpl = function () {
      return globalThis.fetch.apply(globalThis, arguments);
    };
    return cachesImpl.open(CACHE_NAME).then(function (cache) {
      return Promise.all(
        STATIC_ASSETS.map(function (asset) {
          return fetchImpl(asset)
            .then(function (response) {
              if (!response || !response.ok) return null;
              return cache.put(asset, response.clone()).then(function () {
                return asset;
              });
            })
            .catch(function () {
              return null;
            });
        })
      ).then(function (results) {
        return results.filter(Boolean);
      });
    });
  }

  /**
   * Remove stale QuillDeck caches.
   * @param {object} cachesImpl
   * @returns {Promise<string[]>} the removed cache names
   */
  function cleanOldCaches(cachesImpl) {
    if (!cachesImpl) return Promise.resolve([]);
    return cachesImpl.keys().then(function (keys) {
      var removed = [];
      return Promise.all(
        keys.map(function (key) {
          if (key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME) {
            return cachesImpl.delete(key).then(function () {
              removed.push(key);
            });
          }
          return null;
        })
      ).then(function () {
        return removed;
      });
    });
  }

  var api = {
    CACHE_VERSION: CACHE_VERSION,
    CACHE_PREFIX: CACHE_PREFIX,
    CACHE_NAME: CACHE_NAME,
    API_CACHE_NAME: API_CACHE_NAME,
    STATIC_ASSETS: STATIC_ASSETS,
    API_PATTERN: API_PATTERN,
    isApiRequest: isApiRequest,
    cacheFirst: cacheFirst,
    networkFirst: networkFirst,
    staleWhileRevalidate: staleWhileRevalidate,
    queuePendingSave: queuePendingSave,
    replayPendingSaves: replayPendingSaves,
    handleSync: handleSync,
    PENDING_SAVES_CACHE: PENDING_SAVES_CACHE,
    SYNC_TAG: SYNC_TAG,
    handleFetch: handleFetch,
    cacheStaticAssets: cacheStaticAssets,
    cleanOldCaches: cleanOldCaches,
  };

  var scope = typeof self !== 'undefined' ? self : globalThis;
  scope.QuillDeckSW = api;
  if (globalThis && globalThis !== scope) globalThis.QuillDeckSW = api;

  if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
    self.addEventListener('install', function (event) {
      event.waitUntil(
        cacheStaticAssets(self.caches).then(function () {
          return self.skipWaiting();
        })
      );
    });

    self.addEventListener('activate', function (event) {
      event.waitUntil(
        cleanOldCaches(self.caches).then(function () {
          return self.clients.claim();
        })
      );
    });

    self.addEventListener('sync', function (event) {
      event.waitUntil(
        handleSync(event, { fetchImpl: function (u, o) { return fetch(u, o); }, cachesImpl: self.caches, clientsImpl: self.clients })
      );
    });

    self.addEventListener('fetch', function (event) {
      var request = event.request;
      if (!request) return;
      event.respondWith(
        handleFetch(request, { fetchImpl: function (r) { return fetch(r); }, cachesImpl: self.caches })
      );
    });
  }
})();
