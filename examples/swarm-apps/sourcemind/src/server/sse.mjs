// Server-Sent Events helper and stream registry for live progress updates.
// Adapted from portalforge/src/server/sse.mjs.

export const SSE_HEADERS = {
  'content-type': 'text/event-stream',
  'cache-control': 'no-cache',
  connection: 'keep-alive',
  'x-accel-buffering': 'no',
};

export const DEFAULT_HEARTBEAT_MS = 15000;

export function createSSEStream(res, req, { heartbeatMs = DEFAULT_HEARTBEAT_MS } = {}) {
  let closed = false;
  res.writeHead(200, SSE_HEADERS);
  res.write(': connected\n\n');

  const heartbeat = setInterval(() => {
    if (!closed) res.write(': heartbeat\n\n');
  }, heartbeatMs);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  const onClose = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
  };
  req?.on?.('close', onClose);
  res.on?.('close', onClose);

  return {
    send(event, data) {
      if (closed) return false;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      return true;
    },
    close() {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      try {
        res.end();
      } catch {
        // already ended
      }
    },
    get closed() {
      return closed;
    },
  };
}

export function createEventHub(options = {}) {
  const streams = new Map();

  return {
    streams,
    handleRequest(req, res) {
      const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
      const streamId = url.searchParams.get('streamId');
      if (req.method !== 'GET' || !streamId) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'GET with streamId query parameter is required' }));
        return null;
      }
      const stream = createSSEStream(res, req, options);
      streams.set(streamId, stream);
      res.on('close', () => {
        streams.delete(streamId);
      });
      return stream;
    },
    sendTo(streamId, event, data) {
      if (!streamId) return false;
      const stream = streams.get(streamId);
      return stream ? stream.send(event, data) : false;
    },
    close(streamId) {
      const stream = streams.get(streamId);
      if (stream) {
        stream.close();
        streams.delete(streamId);
      }
    },
  };
}

export default { createSSEStream, createEventHub, SSE_HEADERS };
