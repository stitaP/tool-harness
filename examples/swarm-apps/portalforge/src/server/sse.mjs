// US0258: NO REUSE - The card spec explicitly requires createSSEStream(res) returning {send, close},
// which is incompatible with dineflow's SSEManager class pattern. The spec requires a per-connection
// helper, not a broadcast manager. Adapted from dineflow/src/modules/events.ts pattern.
// US0258: Server-Sent Events helper for live progress updates (AI run
// progress, Vid render progress).
//   createSSEStream(res) -> { send(event, data), close() }
//   send writes exactly:  event: <event>\ndata: <json>\n\n
// Pattern adapted from DineFlow's SSEManager (dineflow/src/modules/events.ts,
// US0403) and owner-dashboard route (US0419): heartbeat comment lines and
// req/res 'close' cleanup — here per connection instead of a shared manager.
//
// Reference: https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events

export const SSE_HEADERS = {
  'content-type': 'text/event-stream',
  'cache-control': 'no-cache',
  connection: 'keep-alive',
  'x-accel-buffering': 'no',
};

export const DEFAULT_HEARTBEAT_MS = 15000;

/**
 * Open one SSE stream on a response.
 *
 * @param {import('node:http').ServerResponse} res
 * @param {import('node:http').IncomingMessage} [req] used for disconnect cleanup
 * @param {{heartbeatMs?:number}} [options]
 * @returns {{send:(event:string, data:unknown)=>boolean, close:()=>void, closed:boolean}}
 */
export function createSSEStream(res, req, { heartbeatMs = DEFAULT_HEARTBEAT_MS } = {}) {
  let closed = false;

  res.writeHead(200, SSE_HEADERS);
  // Initial comment opens the stream and flushes proxies.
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
    /**
     * Send one event: `event: <event>\ndata: <json>\n\n`.
     * @param {string} event
     * @param {unknown} data JSON-serialisable payload
     * @returns {boolean} false when the stream is already closed
     */
    send(event, data) {
      if (closed) return false;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      return true;
    },
    /** End the stream (idempotent). */
    close() {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      try { res.end(); } catch { /* already ended */ }
    },
    get closed() { return closed; },
  };
}

/**
 * Registry of live streams keyed by streamId, plus the GET handler for the
 * SSE endpoint (GET /api/events?streamId=:streamId).
 *
 * @param {{heartbeatMs?:number}} [options]
 */
export function createEventHub(options = {}) {
  /** @type {Map<string, {send:(e:string,d:unknown)=>boolean, close:()=>void, closed:boolean}>} */
  const streams = new Map();

  return {
    streams,
    /**
     * Handle GET /api/events?streamId=:streamId.
     * @param {import('node:http').IncomingMessage} req
     * @param {import('node:http').ServerResponse} res
     */
    handleRequest(req, res) {
      const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
      const streamId = url.searchParams.get('streamId');
      if (req.method !== 'GET' || !streamId) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'GET with a streamId query parameter is required' }));
        return null;
      }
      const stream = createSSEStream(res, req, options);
      streams.set(streamId, stream);
      res.on('close', () => {
        streams.delete(streamId);
      });
      return stream;
    },
    /**
     * Send an event to one stream.
     * @param {string} streamId
     * @param {string} event
     * @param {unknown} data
     * @returns {boolean} false when no such stream is connected
     */
    sendTo(streamId, event, data) {
      const stream = streams.get(streamId);
      if (!stream) return false;
      return stream.send(event, data);
    },
    /** Close and forget one stream. */
    close(streamId) {
      const stream = streams.get(streamId);
      if (stream) {
        stream.close();
        streams.delete(streamId);
      }
    },
  };
}

export default createSSEStream;