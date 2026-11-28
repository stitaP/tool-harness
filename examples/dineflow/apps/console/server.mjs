// US0402: Built-in Node HTTP server entrypoint for the installable console web app shell.
// Plain Node.js ES modules (.mjs) on Node's built-in http server, per spec line 57.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSSEManager } from '../../src/modules/events.ts';
import { OrderBook, isTableState, defaultPosDir } from '../../src/modules/orders.ts';
import { loadPlaceholderConfig } from '../../src/services/placeholderConfig.ts';
import { loadStaff, saveStaff, StaffValidationError } from '../../src/modules/staff.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

// US0411: cashier POS order book (dine-in orders + table states + KOTs).
// Built from the US0407 placeholder config tables; state persists as JSON
// under the data dir. Live updates go out over the SSE channel.
function createDefaultOrderBook() {
  const book = OrderBook.fromConfig(loadPlaceholderConfig(defaultPosDir()), {
    dir: defaultPosDir(),
  });
  return book;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendText(res, status, contentType, body) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function handleHealth(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { status: 'error', message: 'method not allowed' });
    return;
  }
  sendJson(res, 200, { status: 'ok', service: 'dineflow-console', version: '0.1.0' });
}

function handleManifest(req, res, publicDir) {
  const file = path.join(publicDir, 'manifest.webmanifest');
  let manifest = null;
  try {
    manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    sendJson(res, 404, { status: 'error', message: 'manifest not found' });
    return;
  }
  sendText(res, 200, 'application/manifest+json', JSON.stringify(manifest));
}

function handleServiceWorker(req, res, publicDir) {
  const file = path.join(publicDir, 'sw.js');
  let sw = null;
  try {
    sw = fs.readFileSync(file, 'utf8');
  } catch {
    sendJson(res, 404, { status: 'error', message: 'service worker not found' });
    return;
  }
  sendText(res, 200, 'application/javascript', sw);
}

function handleStatic(req, res, publicDir) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
  const safePath = path.normalize(pathname).replace(/^(\.\.)+/, '');
  const filePath = path.join(publicDir, safePath);
  const allowedRoot = path.join(publicDir, path.sep);
  if (filePath !== publicDir && !filePath.startsWith(allowedRoot)) {
    sendJson(res, 403, { status: 'error', message: 'forbidden' });
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      sendJson(res, 404, { status: 'error', message: 'not found' });
      return;
    }
    const ext = path.extname(filePath);
    const contentType = ext === '.html' ? 'text/html' : ext === '.js' ? 'text/javascript' : ext === '.css' ? 'text/css' : ext === '.json' ? 'application/json' : 'application/octet-stream';
    sendText(res, 200, contentType, data);
  });
}

// US0403: internal publish trigger for the SSE channel (used by tests and by
// server-side code that wants to push a live update to subscribed apps).
function handlePublish(req, res, sseManager) {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 1e6) req.destroy();
  });
  req.on('end', () => {
    let parsed = null;
    try {
      parsed = JSON.parse(body || '{}');
    } catch {
      sendJson(res, 400, { status: 'error', message: 'invalid JSON body' });
      return;
    }
    const eventName = typeof parsed.event === 'string' && parsed.event ? parsed.event : 'update';
    const data = parsed.data !== undefined ? parsed.data : parsed;
    const payload = typeof data === 'string' ? data : JSON.stringify(data);
    sseManager.publish({ event: eventName, data: payload, id: parsed.id });
    sendJson(res, 200, { status: 'ok', event: eventName, clients: sseManager.clientCount() });
  });
  req.on('error', () => {
    if (!res.headersSent) sendJson(res, 400, { status: 'error', message: 'bad request' });
  });
}

// US0411: read a JSON request body (POS endpoints), with a size cap.
function readJsonBody(req, res, cb) {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 1e6) req.destroy();
  });
  req.on('end', () => {
    let parsed = null;
    try {
      parsed = JSON.parse(body || '{}');
    } catch {
      sendJson(res, 400, { status: 'error', message: 'invalid JSON body' });
      return;
    }
    cb(parsed);
  });
  req.on('error', () => {
    if (!res.headersSent) sendJson(res, 400, { status: 'error', message: 'bad request' });
  });
}

// US0411/US0412: cashier POS endpoints — dine-in order capture, table state
// updates, counter orders (takeaway / delivery / online) and bills.
//   GET  /api/tables                 -> table map with states
//   POST /api/tables/:id/seat        -> free -> seated
//   POST /api/tables/:id/state       -> validated table state transition { state, by? }
//   POST /api/orders                 -> place a dine-in order { tableId, items, by? } (KOT generated)
//   POST /api/orders/counter         -> US0412: counter order { type, items, deliveryFee?, by? } (order + KOT + bill)
//   GET  /api/orders/:id             -> order + KOT + timeline
//   POST /api/orders/:id/served      -> ordered -> food served (kitchen/waiter marks served)
//   POST /api/orders/:id/bill        -> food served -> bill asked
//   POST /api/orders/:id/pay         -> bill asked -> paid
//   GET  /api/bills                  -> US0412: all bills
//   POST /api/bills                  -> US0412: create a bill { type, items, orderId?, deliveryFee?, by? }
//   GET  /api/bills/:id              -> US0412: one bill
//   GET  /api/orders/:id/bills       -> US0412: bills of one order
// US0429: kitchen staff (skills + shifts) endpoints, restricted to head chef or owner.
//   GET  /api/kitchen/staff -> { status, staff }
//   POST /api/kitchen/staff -> replace the staff list { staff: [...] } (validated)
function handleKitchenStaff(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api','kitchen','staff']
  if (parts.length !== 3 || parts[1] !== 'kitchen' || parts[2] !== 'staff') return false;
  const role = req.headers['x-user-role'] ?? req.headers['x-role'];
  if (role !== 'head_chef' && role !== 'owner') {
    sendJson(res, 403, { status: 'error', message: 'head chef or owner role required' });
    return true;
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    return sendJson(res, 200, { status: 'ok', staff: loadStaff() });
  }
  if (req.method === 'POST') {
    return readJsonBody(req, res, (body) => {
      try {
        saveStaff(body.staff ?? []);
        sendJson(res, 200, { status: 'ok', staff: loadStaff() });
      } catch (err) {
        const status = err instanceof StaffValidationError ? 400 : 500;
        sendJson(res, status, { status: 'error', message: err.message });
      }
    });
  }
  sendJson(res, 405, { status: 'error', message: 'method not allowed' });
  return true;
}

function handlePos(req, res, url, orderBook) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const method = req.method;

  if (parts[1] === 'tables' && parts.length === 2 && method === 'GET') {
    return sendJson(res, 200, { status: 'ok', tables: orderBook.listTables() });
  }
  if (parts[1] === 'tables' && parts.length === 4 && parts[3] === 'seat' && method === 'POST') {
    return readJsonBody(req, res, (body) => {
      try {
        const table = orderBook.seat(parts[2], body.by);
        sendJson(res, 200, { status: 'ok', table });
      } catch (err) {
        sendJson(res, 400, { status: 'error', message: err.message });
      }
    });
  }
  if (parts[1] === 'tables' && parts.length === 4 && parts[3] === 'state' && method === 'POST') {
    return readJsonBody(req, res, (body) => {
      try {
        if (!isTableState(body.state)) throw new Error(`unknown table state: ${String(body.state)}`);
        const table = orderBook.transition(parts[2], body.state, body.by);
        sendJson(res, 200, { status: 'ok', table });
      } catch (err) {
        sendJson(res, 400, { status: 'error', message: err.message });
      }
    });
  }
  if (parts[1] === 'orders' && parts.length === 2 && method === 'POST') {
    return readJsonBody(req, res, (body) => {
      try {
        const { order, kot, table } = orderBook.placeOrder({
          tableId: body.tableId,
          items: body.items ?? [],
          by: body.by,
          type: body.type ?? 'dine-in',
        });
        sendJson(res, 201, { status: 'ok', order, kot, table });
      } catch (err) {
        sendJson(res, 400, { status: 'error', message: err.message });
      }
    });
  }
  // US0412: counter order (takeaway / delivery / online) — order + KOT + bill.
  if (parts[1] === 'orders' && parts.length === 3 && parts[2] === 'counter' && method === 'POST') {
    return readJsonBody(req, res, (body) => {
      try {
        const { order, kot, bill } = orderBook.placeCounterOrder({
          type: body.type,
          items: body.items ?? [],
          deliveryFee: body.deliveryFee,
          customer: body.customer,
          by: body.by,
        });
        sendJson(res, 201, { status: 'ok', order, kot, bill });
      } catch (err) {
        sendJson(res, 400, { status: 'error', message: err.message });
      }
    });
  }
  // US0412: bills — list, create, one bill, bills of one order.
  if (parts[1] === 'bills' && parts.length === 2 && method === 'GET') {
    return sendJson(res, 200, { status: 'ok', bills: orderBook.listBills() });
  }
  if (parts[1] === 'bills' && parts.length === 2 && method === 'POST') {
    return readJsonBody(req, res, (body) => {
      try {
        const bill = orderBook.createBill({
          orderId: body.orderId,
          type: body.type,
          items: body.items ?? [],
          deliveryFee: body.deliveryFee,
          by: body.by,
        });
        sendJson(res, 201, { status: 'ok', bill });
      } catch (err) {
        sendJson(res, 400, { status: 'error', message: err.message });
      }
    });
  }
  if (parts[1] === 'bills' && parts.length === 3 && method === 'GET') {
    try {
      return sendJson(res, 200, { status: 'ok', bill: orderBook.getBill(parts[2]) });
    } catch (err) {
      return sendJson(res, 404, { status: 'error', message: err.message });
    }
  }
  if (parts[1] === 'orders' && parts.length === 4 && parts[3] === 'bills' && method === 'GET') {
    try {
      return sendJson(res, 200, { status: 'ok', bills: orderBook.billsForOrder(parts[2]) });
    } catch (err) {
      return sendJson(res, 404, { status: 'error', message: err.message });
    }
  }
  if (parts[1] === 'orders' && parts.length === 3 && method === 'GET') {
    try {
      const order = orderBook.getOrder(parts[2]);
      return sendJson(res, 200, { status: 'ok', order, kot: orderBook.kotForOrder(order.id), timeline: orderBook.timeline(order.id) });
    } catch (err) {
      return sendJson(res, 404, { status: 'error', message: err.message });
    }
  }
  if (parts[1] === 'orders' && parts.length === 4 && method === 'POST') {
    const action = parts[3];
    return readJsonBody(req, res, (body) => {
      try {
        if (action === 'served') {
          const { order, kot, table } = orderBook.markServed(parts[2], body.by);
          return sendJson(res, 200, { status: 'ok', order, kot, table });
        }
        if (action === 'bill') {
          const { order, table } = orderBook.askBill(parts[2], body.by);
          return sendJson(res, 200, { status: 'ok', order, table });
        }
        if (action === 'pay') {
          const { order, table } = orderBook.pay(parts[2], body.by);
          return sendJson(res, 200, { status: 'ok', order, table });
        }
        sendJson(res, 404, { status: 'error', message: `unknown order action: ${action}` });
      } catch (err) {
        sendJson(res, 400, { status: 'error', message: err.message });
      }
    });
  }
  return false;
}

export function createServer({ publicDir = PUBLIC_DIR, sseManager = createSSEManager(), orderBook = createDefaultOrderBook() } = {}) {
  // Live POS updates (order created, KOT, table state) go out over the SSE channel.
  orderBook.onEvent = (evt) => sseManager.publishJson(evt.event, evt.data);

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const send = (handler) => handler(req, res, publicDir);

    if (pathname.startsWith('/api/')) {
      if (handleKitchenStaff(req, res, url) !== false) return;
      const handled = handlePos(req, res, url, orderBook);
      if (handled !== false) return;
      return sendJson(res, 404, { status: 'error', message: 'not found' });
    }

    if (pathname === '/events') {
      if (req.method === 'GET' || req.method === 'HEAD') {
        return sseManager.subscribe(req, res);
      }
      return sendJson(res, 405, { status: 'error', message: 'method not allowed' });
    }
    if (pathname === '/events/publish' && req.method === 'POST') {
      return handlePublish(req, res, sseManager);
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (pathname === '/health') return send(handleHealth);
      if (pathname === '/manifest.webmanifest') return send(handleManifest);
      if (pathname === '/sw.js') return send(handleServiceWorker);
      return send(handleStatic);
    }
    sendJson(res, 405, { status: 'error', message: 'method not allowed' });
  });

  return server;
}

export function startServer({ port = 3000, publicDir = PUBLIC_DIR } = {}) {
  const server = createServer({ publicDir });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve(server));
  });
}

export { PUBLIC_DIR };

if (process.argv[1] && process.argv[1].endsWith('server.mjs')) {
  const port = Number(process.env.PORT || 3000);
  startServer({ port }).then((server) => {
    server.listen(port, () => {
      // eslint-disable-next-line no-console
      console.log(`DineFlow console server listening on http://localhost:${port}`);
    });
  });
}
