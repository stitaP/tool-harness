// US0444: Aggregator-facing delivery integration plan — adapter boundary only.
// No live Swiggy/Zomato API calls are made here: until the owner provides
// partner API access, aggregator orders enter through the manual entry
// screen, which reuses the customer delivery order flow (online-orders.ts).
import { placeOnlineOrder, type OnlineOrderRequest, type PlaceOrderResult } from './online-orders.ts';

/** One normalized line of an aggregator order, in our own terms. */
export interface NormalizedLine {
  name: string;
  qty: number;
  priceInr: number;
}

/** The design-defined normalized delivery order every partner maps into. */
export interface NormalizedOrder {
  partner: string;
  partnerOrderId: string;
  lines: NormalizedLine[];
  customerName: string;
  totalInr: number;
}

/**
 * The adapter boundary. A real partner integration implements this; until
 * the owner provides API access, only the sample adapter below exists and
 * operators use the manual entry screen instead.
 */
export interface AggregatorAdapter {
  partner: string;
  parseOrder(payload: unknown): NormalizedOrder;
}

/** Recorded sample payload used by the tests (no live API involved). */
export const SWIGGY_SAMPLE_PAYLOAD = {
  order_id: 'SWG-1001',
  customer: { name: 'Asha Rao' },
  items: [
    { name: 'Paneer Butter Masala', qty: 1, price_inr: 240 },
    { name: 'Garlic Naan', qty: 2, price_inr: 60 },
  ],
  total_inr: 360,
} as const;

function requireField<T>(value: T, field: string): T {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    throw new Error(`malformed payload: missing field "${field}"`);
  }
  return value;
}

/**
 * Sample Swiggy adapter. Maps a recorded partner payload into the
 * normalized order; a malformed payload throws naming the missing field.
 * TODO_OWNER: replace with the real Swiggy partner API mapping once the
 * owner provides partner API access and credentials.
 */
export class SwiggySampleAdapter implements AggregatorAdapter {
  readonly partner = 'swiggy';

  parseOrder(payload: unknown): NormalizedOrder {
    const p = (payload ?? {}) as Record<string, unknown>;
    const partnerOrderId = requireField(p.order_id, 'order_id') as string;
    const customer = requireField(p.customer, 'customer') as Record<string, unknown>;
    const customerName = requireField(customer.name, 'customer.name') as string;
    const items = requireField(p.items, 'items');
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('malformed payload: missing field "items" (non-empty array required)');
    }
    const lines: NormalizedLine[] = items.map((it) => {
      const item = (it ?? {}) as Record<string, unknown>;
      const name = requireField(item.name, 'items[].name') as string;
      const qty = Number(requireField(item.qty, 'items[].qty'));
      if (!Number.isFinite(qty) || !Number.isInteger(qty) || qty <= 0) {
        throw new Error('malformed payload: field "items[].qty" must be a positive integer');
      }
      const priceInr = Number(requireField(item.price_inr, 'items[].price_inr'));
      if (!Number.isFinite(priceInr) || priceInr < 0) {
        throw new Error('malformed payload: field "items[].price_inr" must be a non-negative number');
      }
      return { name, qty, priceInr };
    });
    const totalInr = Number(requireField(p.total_inr, 'total_inr'));
    if (!Number.isFinite(totalInr) || totalInr < 0) {
      throw new Error('malformed payload: field "total_inr" must be a non-negative number');
    }
    return { partner: this.partner, partnerOrderId, lines, customerName, totalInr };
  }
}

/** The adapters we know about. TODO_OWNER: swiggy, zomato, or both. */
export const ADAPTERS: AggregatorAdapter[] = [new SwiggySampleAdapter()];

export function adapterFor(partner: string): AggregatorAdapter {
  const found = ADAPTERS.find((a) => a.partner === partner);
  if (!found) throw new Error(`no adapter for partner "${partner}"`);
  return found;
}

/**
 * Manual entry path: with no aggregator API access configured, an operator
 * enters the aggregator order by hand and it goes through the exact same
 * delivery order creation flow the customer app uses.
 */
export function manualDeliveryOrder(req: OnlineOrderRequest): PlaceOrderResult {
  if (req.type !== 'delivery') throw new Error('manual aggregator entry creates delivery orders');
  return placeOnlineOrder({ ...req, type: 'delivery' });
}
