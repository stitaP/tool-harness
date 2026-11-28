// US0406: /api/waiter/* routes for the waiter phone app. Every route checks the
// session role via auth.mjs (owner always allowed): no session -> 401, wrong
// role -> 403. roleOf is injected so tests can supply a header-based role.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { OrderBook } from '../../modules/orders.ts';
import type { KotService } from '../../modules/kot.ts';
import type { SSEManager } from '../../modules/events.ts';
import * as waiter from '../../modules/waiter.ts';

export interface WaiterRouteContext {
  book: OrderBook;
  kots: KotService;
  sse: SSEManager;
  roleOf: (req: IncomingMessage) => string | null;
}

export type RegisterFn = (
  method: string,
  pattern: RegExp,
  handler: (req: IncomingMessage, res: ServerResponse, match: RegExpMatchArray) => void,
) => void;

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function registerWaiterRoutes(ctx: WaiterRouteContext, register: RegisterFn): void {
  const guard = (req: IncomingMessage, res: ServerResponse): boolean => {
    const role = ctx.roleOf(req);
    if (!role) { sendJson(res, 401, { error: 'no session' }); return false; }
    if (role !== 'waiter' && role !== 'owner') { sendJson(res, 403, { error: 'waiter role required' }); return false; }
    return true;
  };

  register('GET', /^\/api\/waiter\/tables\/?$/, (req, res) => {
    if (!guard(req, res)) return;
    sendJson(res, 200, { tables: waiter.tableMap(ctx.book) });
  });

  register('POST', /^\/api\/waiter\/tables\/([^/]+)\/open\/?$/, async (req, res, m) => {
    if (!guard(req, res)) return;
    const body = await readBody(req);
    const view = waiter.openTable(ctx.book, m[1], String(body.waiterId ?? ''), ctx.sse);
    sendJson(res, 200, { table: view });
  });

  register('POST', /^\/api\/waiter\/tables\/([^/]+)\/items\/?$/, async (req, res, m) => {
    if (!guard(req, res)) return;
    const body = await readBody(req);
    waiter.addItems(ctx.book, m[1], (body.lines as waiter.WaiterLineInput[]) ?? []);
    sendJson(res, 200, { ok: true });
  });

  register('POST', /^\/api\/waiter\/tables\/([^/]+)\/kot\/?$/, (req, res, m) => {
    if (!guard(req, res)) return;
    const kot = waiter.sendKot(ctx.book, ctx.kots, m[1], ctx.sse);
    sendJson(res, 200, { kot });
  });

  register('GET', /^\/api\/waiter\/tables\/([^/]+)\/dishes\/?$/, (req, res, m) => {
    if (!guard(req, res)) return;
    const t = ctx.book.getTable(m[1]);
    const orderId = (t as { currentOrderId?: string }).currentOrderId ?? '';
    sendJson(res, 200, { dishes: waiter.dishViews(ctx.kots, orderId, () => null) });
  });

  register('POST', /^\/api\/waiter\/tables\/([^/]+)\/served\/?$/, async (req, res, m) => {
    if (!guard(req, res)) return;
    const body = await readBody(req);
    waiter.markServed(ctx.book, ctx.kots, m[1], String(body.lineId ?? ''), ctx.sse);
    sendJson(res, 200, { ok: true });
  });

  register('POST', /^\/api\/waiter\/tables\/([^/]+)\/bill\/?$/, (req, res, m) => {
    if (!guard(req, res)) return;
    const table = waiter.callBill(ctx.book, m[1], ctx.sse);
    sendJson(res, 200, { table });
  });
}
