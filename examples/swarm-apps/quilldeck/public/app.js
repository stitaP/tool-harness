// US0363: QuillDeck app shell client — service worker registration.
//
// Adapted from the DineFlow console installable web app shell
// (dineflow/apps/console/public/app.js, US0404): the same
// `navigator.serviceWorker.register('/sw.js')` boot block, reduced to the
// PWA registration QuillDeck needs (no SSE channel in this story).
//
// The registration is exported so tests can drive it with a fake navigator,
// and it also runs automatically in the browser.

export const SERVICE_WORKER_URL = '/sw.js';

/**
 * Register the QuillDeck service worker.
 * @param {{navigator?: object}} [options] - injectable navigator (tests)
 * @returns {Promise<object|null>} the registration, or null when unsupported
 */
export function registerServiceWorker(options = {}) {
  const nav = options.navigator ?? globalThis.navigator;
  if (!nav || !('serviceWorker' in nav)) return Promise.resolve(null);
  return Promise.resolve(nav.serviceWorker.register(SERVICE_WORKER_URL)).catch(() => null);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    registerServiceWorker();
  });
}
