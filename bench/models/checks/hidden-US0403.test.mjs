// US0403: tests for the Server-Sent Events live update channel (E1-S3).
// Run: node --test tests/E1-S3-events.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../apps/console/server.mjs';
import { createSSEManager } from '../src/modules/events.ts';

const CONSOLE_PUBLIC = new URL('../apps/console/public/', import.meta.url).pathname;

function startServer(sseManager) {
  const server = createServer({ publicDir: CONSOLE_PUBLIC, sseManager });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

// Stop a server even while SSE connections are still open.
async function stopServer(server, sseManager) {
  sseManager.closeAll();
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}

// Read from the SSE stream until a full event frame (blank-line terminated) that
// carries data arrives; comment-only frames (heartbeats) are skipped.
async function readEvent(reader, decoder) {
  let text = '';
  while (true) {
    let frame = '';
    while (!frame.includes('\n\n')) {
      const { value, done } = await reader.read();
      if (done) return text + frame;
      frame += decoder.decode(value, { stream: true });
    }
    text += frame;
    if (/^data:/m.test(frame)) return text;
  }
}

test('E1-S3: SSE endpoint sets required event-stream headers', { timeout: 5000 }, async () => {
  const sseManager = createSSEManager();
  const { server, port } = await startServer(sseManager);
  try {
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/events`, {
      signal: controller.signal,
      headers: { Accept: 'text/event-stream' },
    });
    assert.equal(res.status, 200, 'SSE endpoint should return status 200');
    assert.match(
      res.headers.get('content-type') || '',
      /^text\/event-stream/,
      'Content-Type should be text/event-stream',
    );
    assert.equal(res.headers.get('cache-control'), 'no-cache', 'Cache-Control should be no-cache');
    assert.equal(res.headers.get('connection'), 'keep-alive', 'Connection should be keep-alive');
    controller.abort();
    await res.body?.cancel().catch(() => {});
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E1-S3: subscribed client receives a published event (order.status)', { timeout: 5000 }, async () => {
  const sseManager = createSSEManager();
  const { server, port } = await startServer(sseManager);
  try {
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/events`, {
      signal: controller.signal,
      headers: { Accept: 'text/event-stream' },
    });
    assert.equal(res.status, 200);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    try {
      // Wait until the client is registered server-side.
      await waitFor(() => sseManager.clientCount() === 1);

      sseManager.publish({
        event: 'order.status',
        data: JSON.stringify({ orderId: 'ord-1', status: 'confirmed' }),
      });

      const frame = await readEvent(reader, decoder);
      assert.match(frame, /event: order\.status\n/, 'frame should carry the event name');
      assert.match(
        frame,
        /data: \{"orderId":"ord-1","status":"confirmed"\}\n\n/,
        'frame should carry the JSON payload as SSE data',
      );
    } finally {
      await reader.cancel();
      controller.abort();
    }
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E1-S3: publish endpoint emits an event to SSE subscribers (stock.updated)', { timeout: 5000 }, async () => {
  const sseManager = createSSEManager();
  const { server, port } = await startServer(sseManager);
  try {
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/events`, {
      signal: controller.signal,
      headers: { Accept: 'text/event-stream' },
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    try {
      await waitFor(() => sseManager.clientCount() === 1);

      const pub = await fetch(`http://127.0.0.1:${port}/events/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'stock.updated', data: { sku: 'SKU-7', qty: 12 } }),
      });
      assert.equal(pub.status, 200, 'publish endpoint should return 200');
      const pubBody = await pub.json();
      assert.equal(pubBody.status, 'ok');

      const frame = await readEvent(reader, decoder);
      assert.match(frame, /event: stock\.updated\n/, 'frame should carry the published event name');
      assert.match(
        frame,
        /data: \{"sku":"SKU-7","qty":12\}\n\n/,
        'frame should carry the published JSON payload',
      );
    } finally {
      await reader.cancel();
      controller.abort();
    }
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E1-S3: disconnected client is removed and does not break publish', { timeout: 5000 }, async () => {
  const sseManager = createSSEManager();
  const { server, port } = await startServer(sseManager);
  try {
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/events`, {
      signal: controller.signal,
      headers: { Accept: 'text/event-stream' },
    });
    await waitFor(() => sseManager.clientCount() === 1);
    controller.abort();
    await res.body?.cancel().catch(() => {});
    await waitFor(() => sseManager.clientCount() === 0);

    // Publishing with no clients must not throw.
    sseManager.publishJson('order.created', { orderId: 'ord-2' });
    assert.equal(sseManager.clientCount(), 0);
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E1-S3: server is a Node built-in http server (no new framework)', { timeout: 5000 }, async () => {
  const sseManager = createSSEManager();
  const server = createServer({ publicDir: CONSOLE_PUBLIC, sseManager });
  try {
    assert.ok(server instanceof http.Server, 'server should be an instance of Node http.Server');
  } finally {
    await stopServer(server, sseManager);
  }
});

async function waitFor(condition, timeoutMs = 3000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
