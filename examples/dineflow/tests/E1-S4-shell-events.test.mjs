// US0404: tests for wiring the installable app shell to the live events channel (E1-S4).
// Run: node --test tests/E1-S4-shell-events.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../apps/console/server.mjs';
import { createSSEManager } from '../src/modules/events.ts';
import {
  SSE_ENDPOINT,
  DEFAULT_EVENT_NAME,
  connectLiveEvents,
  wireLiveEvents,
} from '../apps/console/public/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONSOLE_PUBLIC = path.resolve(__dirname, '..', 'apps', 'console', 'public');
const APP_JS = fs.readFileSync(path.join(CONSOLE_PUBLIC, 'app.js'), 'utf8');
const SW_JS = fs.readFileSync(path.join(CONSOLE_PUBLIC, 'sw.js'), 'utf8');

function startServer(sseManager) {
  const server = createServer({ publicDir: CONSOLE_PUBLIC, sseManager });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function stopServer(server, sseManager) {
  sseManager.closeAll();
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}

async function waitFor(condition, timeoutMs = 3000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// Minimal DOM stand-ins so the shell client's display/status handling runs
// under Node exactly as it does in the browser.
function fakeElement(doc, id) {
  return {
    id,
    ownerDocument: doc,
    textContent: '',
    dataset: {},
    children: [],
    appendChild(child) {
      this.children.push(child);
    },
    removeChild(child) {
      this.children = this.children.filter((c) => c !== child);
    },
    get firstChild() {
      return this.children[0] ?? null;
    },
  };
}

function fakeDocument() {
  const doc = {
    elements: {},
    getElementById(id) {
      return (this.elements[id] ??= fakeElement(this, id));
    },
    createElement(tag) {
      return fakeElement(this, tag);
    },
  };
  return doc;
}

// A real SSE client (fetch + stream parsing) shaped like the browser's
// EventSource, so connectLiveEvents() is exercised end to end against the
// actual server channel.
class TestEventSource {
  static base = '';
  constructor(endpoint) {
    this.listeners = new Map();
    this.readyState = 0; // CONNECTING
    this._controller = new AbortController();
    this._connect(endpoint);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  _dispatch(type, event) {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
  }
  async _connect(endpoint) {
    try {
      const res = await fetch(`${TestEventSource.base}${endpoint}`, {
        signal: this._controller.signal,
        headers: { Accept: 'text/event-stream' },
      });
      this.readyState = 1; // OPEN
      this._dispatch('open', { type: 'open' });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const parsed = { event: '', data: '', id: '' };
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) parsed.event = line.slice(6).trim();
            else if (line.startsWith('data:')) parsed.data += line.slice(5).trim();
            else if (line.startsWith('id:')) parsed.id = line.slice(3).trim();
          }
          if (parsed.data) {
            const type = parsed.event || 'message';
            // Like a lenient EventSource shim: deliver named events to
            // listeners of their own type AND to 'message' listeners.
            this._dispatch(type, { type, data: parsed.data, lastEventId: parsed.id });
            if (type !== 'message') this._dispatch('message', { type, data: parsed.data, lastEventId: parsed.id });
          }
        }
      }
    } catch {
      // aborted or stream ended
    }
    this.readyState = 2; // CLOSED
    this._dispatch('error', { type: 'error' });
  }
  close() {
    this.readyState = 2;
    this._controller.abort();
  }
}

test('E1-S4: shell client exposes the SSE channel endpoint and a subscription function', () => {
  assert.equal(SSE_ENDPOINT, '/events', 'shell client should subscribe to the server SSE endpoint /events');
  assert.equal(DEFAULT_EVENT_NAME, 'update', 'default event name should match the events module default');
  assert.equal(typeof connectLiveEvents, 'function', 'connectLiveEvents should be exported');
  assert.equal(typeof wireLiveEvents, 'function', 'wireLiveEvents should be exported');
  assert.match(APP_JS, /new EventSourceImpl\(endpoint\)/, 'client should open one EventSource to the endpoint');
});

test('E1-S4: given the shell client is loaded, when the server emits an event, the client receives it through SSE', { timeout: 8000 }, async () => {
  const sseManager = createSSEManager();
  const { server, port } = await startServer(sseManager);
  try {
    TestEventSource.base = `http://127.0.0.1:${port}`;
    const doc = fakeDocument();
    const handle = connectLiveEvents({ EventSourceImpl: TestEventSource, options: { document: doc } });

    // Wait until the shell client is subscribed server-side.
    await waitFor(() => sseManager.clientCount() === 1);
    // The shell shows the connected status once the stream is open.
    await waitFor(() => doc.getElementById('live-status').dataset.state === 'connected');
    assert.equal(doc.getElementById('live-status').textContent, 'live');

    // Server emits an event -> the shell client receives it through SSE.
    sseManager.publish({
      event: 'order.status',
      data: JSON.stringify({ orderId: 'ord-42', status: 'confirmed' }),
    });
    await waitFor(() => handle.received.length === 1);
    assert.deepEqual(handle.received[0], {
      event: 'order.status',
      data: '{"orderId":"ord-42","status":"confirmed"}',
    });

    // The minimal live event display shows the received message.
    const log = doc.getElementById('live-events');
    assert.equal(log.children.length, 1, 'one event should be displayed');
    assert.equal(log.children[0].dataset.event, 'order.status');
    assert.match(log.children[0].textContent, /order\.status: \{"orderId":"ord-42","status":"confirmed"\}/);

    // A second, default-named event also arrives (input 2). It is delivered
    // both under its own type ('update') and as 'message', so count only
    // entries whose event name is 'update'.
    sseManager.publishJson('update', { hello: 'world' });
    await waitFor(() => handle.received.some((e) => e.event === 'update' && e.data === '{"hello":"world"}'));
    const update = handle.received.find((e) => e.event === 'update');
    assert.equal(update.data, '{"hello":"world"}');

    handle.close();
    assert.equal(doc.getElementById('live-status').dataset.state, 'disconnected');
    assert.equal(doc.getElementById('live-status').textContent, 'offline');
    await waitFor(() => sseManager.clientCount() === 0);
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E1-S4: events published through the server publish endpoint reach the shell client', { timeout: 8000 }, async () => {
  const sseManager = createSSEManager();
  const { server, port } = await startServer(sseManager);
  try {
    TestEventSource.base = `http://127.0.0.1:${port}`;
    const doc = fakeDocument();
    const handle = connectLiveEvents({ EventSourceImpl: TestEventSource, options: { document: doc } });
    await waitFor(() => sseManager.clientCount() === 1);

    const pub = await fetch(`http://127.0.0.1:${port}/events/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'stock.updated', data: { sku: 'SKU-7', qty: 12 } }),
    });
    assert.equal(pub.status, 200);
    await waitFor(() => handle.received.length === 1);
    assert.equal(handle.received[0].event, 'stock.updated');
    assert.equal(handle.received[0].data, '{"sku":"SKU-7","qty":12}');
    handle.close();
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E1-S4: the live event path uses a single SSE subscription and no polling', () => {
  assert.ok(!/\bsetInterval\b/.test(APP_JS), 'app.js must not use setInterval (no polling)');
  assert.ok(!/\bsetTimeout\b/.test(APP_JS), 'app.js must not use setTimeout-based refresh loops');
  const opens = APP_JS.match(/new EventSourceImpl\(endpoint\)/g) ?? [];
  assert.equal(opens.length, 1, 'exactly one EventSource subscription should be created');
  assert.ok(!/fetch\(/.test(APP_JS), 'app.js should not fetch on a schedule; only the SSE stream is used');
});

test('E1-S4: the service worker serves the shell client for installation/offline and never caches the live channel', async () => {
  // Static wiring checks on the served file.
  assert.match(SW_JS, /addEventListener\('install'/, 'sw should register an install handler');
  assert.match(SW_JS, /addEventListener\('activate'/, 'sw should register an activate handler');
  assert.match(SW_JS, /addEventListener\('fetch'/, 'sw should register a fetch handler');
  assert.match(SW_JS, /'\/app\.js'/, 'the shell client app.js must be in the cached SHELL list');
  assert.match(SW_JS, /url\.pathname === '\/events'/, 'the SSE channel must be excluded from the fetch handler');
  assert.ok(!/caches\.open[^;]*put\([^)]*events/.test(SW_JS), 'the SSE channel must never be cached');

  // Served over HTTP like a real install: sw.js and app.js are reachable.
  const sseManager = createSSEManager();
  const { server, port } = await startServer(sseManager);
  try {
    const sw = await fetch(`http://127.0.0.1:${port}/sw.js`);
    assert.equal(sw.status, 200);
    assert.match(sw.headers.get('content-type') || '', /javascript/);
    const swBody = await sw.text();
    assert.match(swBody, /'\/app\.js'/, 'served service worker should cache the shell client');

    const app = await fetch(`http://127.0.0.1:${port}/app.js`);
    assert.equal(app.status, 200, 'the shell client app.js should be served');
    assert.match(app.headers.get('content-type') || '', /javascript/);
    const appBody = await app.text();
    assert.match(appBody, /EventSource/, 'served shell client should subscribe via EventSource');
    assert.match(appBody, /\/events/, 'served shell client should target the /events SSE endpoint');
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E1-S4: wireLiveEvents reports status and appends messages for a plain event source', () => {
  const doc = fakeDocument();
  const calls = [];
  const source = {
    readyState: 0,
    addEventListener(type, fn) {
      calls.push(type);
      (this._l ??= {})[type] = fn;
    },
    close() {
      this.readyState = 2;
    },
  };
  const handle = wireLiveEvents(source, { document: doc });
  assert.ok(calls.includes('message'), 'a message listener should be registered for live events');
  assert.ok(calls.includes('open'), 'an open listener should be registered for status');
  assert.ok(calls.includes('error'), 'an error listener should be registered for status');

  source._l.open();
  assert.equal(doc.getElementById('live-status').textContent, 'live');
  assert.equal(doc.getElementById('live-status').dataset.state, 'connected');

  source._l.message({ type: 'order.created', data: '{"orderId":"ord-9"}' });
  assert.deepEqual(handle.received, [{ event: 'order.created', data: '{"orderId":"ord-9"}' }]);
  const log = doc.getElementById('live-events');
  assert.equal(log.children.length, 1);
  assert.match(log.children[0].textContent, /order\.created: \{"orderId":"ord-9"\}/);

  handle.close();
  assert.equal(doc.getElementById('live-status').textContent, 'offline');
  assert.equal(doc.getElementById('live-status').dataset.state, 'disconnected');
});
