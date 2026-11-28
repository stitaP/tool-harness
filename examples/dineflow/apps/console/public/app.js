// US0404: DineFlow console installable web app shell client.
// Subscribes to the server's Server-Sent Events channel (/events) so every
// app built on this shell receives live updates without polling.
// Adapted from the owner's earlier installable team-app shell
// (oat-and-ember-bakes apps/console/public/m/m.js): service worker
// registration + a live channel, here SSE instead of interval refresh.
//
// The shell is environment-agnostic: in a browser it uses the native
// EventSource; under Node (tests) it uses the exported connectLiveEvents()
// with any EventSource-compatible factory. No polling anywhere: the only
// network traffic is the single long-lived GET /events stream.

export const SSE_ENDPOINT = '/events';
export const DEFAULT_EVENT_NAME = 'update';

// ---- live event display / status handling (minimal shell UI) ----

function defaultElements(doc) {
  return {
    status: doc.getElementById('live-status'),
    log: doc.getElementById('live-events'),
  };
}

function setStatus(el, text, state) {
  if (!el) return;
  el.textContent = text;
  el.dataset.state = state;
}

function appendEvent(el, eventName, data) {
  if (!el) return;
  const entry = el.ownerDocument.createElement('li');
  entry.dataset.event = eventName;
  let pretty = data;
  try {
    pretty = JSON.stringify(JSON.parse(data));
  } catch {
    // keep raw text for non-JSON payloads
  }
  entry.textContent = `${eventName}: ${pretty}`;
  el.appendChild(entry);
  while (el.children.length > 50) el.removeChild(el.firstChild);
}

/**
 * Wire a live event source to the shell display.
 * `events` lists the SSE event types the shell listens to; 'message' is the
 * default (unnamed) SSE event. Returns a handle with close() and the
 * received events.
 */
export function wireLiveEvents(
  source,
  { document: doc = globalThis.document, events = ['message', DEFAULT_EVENT_NAME] } = {},
) {
  const els = defaultElements(doc);
  const received = [];
  let closed = false;

  const onMessage = (msg) => {
    const name = msg.type && msg.type !== 'message' ? msg.type : DEFAULT_EVENT_NAME;
    received.push({ event: name, data: String(msg.data ?? '') });
    appendEvent(els.log, name, String(msg.data ?? ''));
  };
  // The default SSE event arrives as 'message'; named events arrive under
  // their own type. A real browser EventSource dispatches a named event to
  // listeners of that type, and an unnamed event to 'message'. Listen to
  // 'message' (default events) plus the default event name and any extra
  // listed event names.
  for (const name of new Set(['message', DEFAULT_EVENT_NAME, ...events])) {
    source.addEventListener(name, onMessage);
  }

  source.addEventListener('open', () => setStatus(els.status, 'live', 'connected'));
  source.addEventListener('error', () => {
    if (closed) return;
    // EventSource reconnects by itself; the shell just reports the state.
    setStatus(els.status, source.readyState === 2 ? 'offline' : 'reconnecting', 'disconnected');
  });

  return {
    received,
    close() {
      closed = true;
      source.close();
      setStatus(els.status, 'offline', 'disconnected');
    },
  };
}

/**
 * Subscribe the shell client to the SSE channel.
 * `EventSourceImpl` is injectable for tests; in the browser the native
 * global is used. This is the ONLY subscription path — no polling.
 */
export function connectLiveEvents({
  endpoint = SSE_ENDPOINT,
  EventSourceImpl = globalThis.EventSource,
  options,
} = {}) {
  if (typeof EventSourceImpl !== 'function') {
    throw new Error('EventSource is not available in this environment');
  }
  const source = new EventSourceImpl(endpoint);
  return wireLiveEvents(source, options);
}

// ---- browser boot: register the service worker, then connect live events ----

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    // Service worker shell: serves the cached app shell for installation and
    // offline; live data always comes fresh over SSE (never cached).
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        setStatus(defaultElements(document).status, 'offline', 'disconnected');
      });
    }
    connectLiveEvents();
  });
}
