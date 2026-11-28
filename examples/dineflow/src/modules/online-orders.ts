// US0441: Online ordering back end — pickup and delivery orders.
// Menu for online (available items only), cart validation, pickup/delivery
// order creation through the existing orders module, and order.created SSE.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { loadMenu, isAvailableFor } from './menu.ts';
import { linePrice } from './menuOptions.ts';
import { OrderBook, deliveryFeeFor } from './orders.ts';
import { createSSEManager, type SSEManager } from './events.ts';

export const DELIVERY_RADIUS_KM = 6;
export const DELIVERY_CONFIG_FILE = 'src/config/delivery.json';
export const ORDER_CREATED_EVENT = 'order.created';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface OnlineLineInput {
  itemId: string;
  variantId?: string | null;
  addonIds?: string[];
  qty: number;
}

export interface OnlineCustomer {
  name: string;
  phone: string;
}

export interface OnlineAddress {
  text: string;
  lat: number;
  lng: number;
}

export interface OnlineOrderRequest {
  type: 'pickup' | 'delivery';
  lines: OnlineLineInput[];
  customer: OnlineCustomer;
  address?: OnlineAddress;
}

export interface PricedLine {
  itemId: string;
  variantId: string | null;
  addonIds: string[];
  qty: number;
  unitPriceInr: number;
  lineTotalInr: number;
}

export interface OnlineMenuEntry {
  id: string;
  name: string;
  price: number;
}

export interface PlaceOrderResult {
  orderId: string;
  totalInr: number;
  deliveryFeeInr: number;
}

export interface OrderBookLike {
  create(input: Record<string, unknown>): { id: string } & Record<string, unknown>;
}

export interface PlaceOrderOptions {
  dir?: string;
  restaurant?: GeoPoint;
  book?: OrderBookLike;
  sse?: SSEManager;
  publish?: (event: string, payload: Record<string, unknown>) => void;
}

let defaultSse: SSEManager | null = null;
function sseOrDefault(opts: PlaceOrderOptions): SSEManager {
  if (opts.sse) return opts.sse;
  defaultSse ??= createSSEManager();
  return defaultSse;
}

function publishOrderCreated(
  opts: PlaceOrderOptions,
  payload: Record<string, unknown>,
): void {
  if (opts.publish) opts.publish(ORDER_CREATED_EVENT, payload);
  else sseOrDefault(opts).publishJson(ORDER_CREATED_EVENT, payload);
}

/** Great-circle distance in km between two GPS points. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const la1 = toRad(a.lat);
  const la2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Restaurant location from src/config/delivery.json (TODO_OWNER until set). */
export function loadRestaurantLocation(
  configPath: string = DELIVERY_CONFIG_FILE,
): GeoPoint {
  const raw = JSON.parse(readFileSync(configPath, 'utf8')) as {
    restaurant: GeoPoint;
  };
  return raw.restaurant;
}

/** GET /api/online/menu — only items available for the "online" order type. */
export function onlineMenu(dir?: string): OnlineMenuEntry[] {
  return loadMenu(dir)
    .filter((item) => isAvailableFor(item, 'online'))
    .map((item) => ({ id: item.id, name: item.name, price: item.price }));
}

/** Validate the cart and price every line with menuOptions.linePrice. */
export function validateCart(
  lines: readonly OnlineLineInput[],
  dir?: string,
): { priced: PricedLine[]; subtotalInr: number } {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new Error('Cart is empty');
  }
  const priced: PricedLine[] = [];
  let subtotalInr = 0;
  for (const line of lines) {
    if (!line || typeof line.itemId !== 'string' || line.itemId === '') {
      throw new Error('Each cart line needs an itemId');
    }
    const qty = Number(line.qty);
    if (!Number.isFinite(qty) || !Number.isInteger(qty) || qty <= 0) {
      throw new Error(`Invalid quantity for item ${line.itemId}`);
    }
    const addonIds = line.addonIds ?? [];
    const unitPriceInr = linePrice(
      line.itemId,
      line.variantId ?? null,
      addonIds,
      dir,
    );
    const lineTotalInr = unitPriceInr * qty;
    subtotalInr += lineTotalInr;
    priced.push({
      itemId: line.itemId,
      variantId: line.variantId ?? null,
      addonIds,
      qty,
      unitPriceInr,
      lineTotalInr,
    });
  }
  return { priced, subtotalInr };
}

/**
 * POST /api/online/orders — validate type + cart, check the 6 km delivery
 * radius for delivery orders, create the order through OrderBook and publish
 * order.created over SSE.
 */
export function placeOnlineOrder(
  req: OnlineOrderRequest,
  opts: PlaceOrderOptions = {},
): PlaceOrderResult {
  if (req.type !== 'pickup' && req.type !== 'delivery') {
    throw new Error('type must be "pickup" or "delivery"');
  }
  if (
    !req.customer ||
    typeof req.customer.name !== 'string' ||
    typeof req.customer.phone !== 'string'
  ) {
    throw new Error('customer needs name and phone');
  }
  const { priced, subtotalInr } = validateCart(req.lines, opts.dir);

  let deliveryFeeInr = 0;
  let address: OnlineAddress | undefined;
  if (req.type === 'delivery') {
    if (
      !req.address ||
      typeof req.address.lat !== 'number' ||
      typeof req.address.lng !== 'number'
    ) {
      throw new Error('Delivery orders need an address with lat and lng');
    }
    const restaurant = opts.restaurant ?? loadRestaurantLocation();
    const km = haversineKm(restaurant, req.address);
    if (km > DELIVERY_RADIUS_KM) {
      throw new Error(
        `outside delivery area: address is ${km.toFixed(1)} km away (max ${DELIVERY_RADIUS_KM} km)`,
      );
    }
    deliveryFeeInr = deliveryFeeFor('delivery', subtotalInr);
    address = req.address;
  }

  const book = opts.book ?? (new OrderBook(opts.dir) as unknown as OrderBookLike);
  const order = book.create({
    type: req.type,
    items: priced,
    customer: req.customer,
    ...(address ? { address } : {}),
    source: 'online',
  });
  const orderId = order.id;
  const totalInr = subtotalInr + deliveryFeeInr;
  publishOrderCreated(opts, {
    orderId,
    type: req.type,
    totalInr,
    at: new Date().toISOString(),
  });
  return { orderId, totalInr, deliveryFeeInr };
}

// ---------------------------------------------------------------------------
// HTTP handlers (mounted by apps/console/server.mjs at /api/online/*).
// ---------------------------------------------------------------------------

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  return JSON.parse(raw);
}

export async function handleOnlineMenu(
  req: IncomingMessage,
  res: ServerResponse,
  opts: PlaceOrderOptions = {},
): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'method not allowed' });
    return;
  }
  sendJson(res, 200, { items: onlineMenu(opts.dir) });
}

export async function handleOnlineOrders(
  req: IncomingMessage,
  res: ServerResponse,
  opts: PlaceOrderOptions = {},
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'method not allowed' });
    return;
  }
  let body: OnlineOrderRequest;
  try {
    body = (await readBody(req)) as OnlineOrderRequest;
  } catch {
    sendJson(res, 400, { error: 'invalid JSON body' });
    return;
  }
  try {
    const result = placeOnlineOrder(body, opts);
    sendJson(res, 201, result);
  } catch (err) {
    sendJson(res, 400, { error: (err as Error).message });
  }
}

/** Small router for the online ordering API (used by the console server). */
export function createOnlineRouter(opts: PlaceOrderOptions = {}) {
  return createServer(async (req, res) => {
    const url = (req.url ?? '').split('?')[0];
    if (url === '/api/online/menu') return handleOnlineMenu(req, res, opts);
    if (url === '/api/online/orders') return handleOnlineOrders(req, res, opts);
    sendJson(res, 404, { error: 'not found' });
  });
}
