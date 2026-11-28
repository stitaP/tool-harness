// US0444: aggregator-facing delivery integration plan — adapter boundary and
// manual entry path. No live aggregator API calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADAPTERS,
  SWIGGY_SAMPLE_PAYLOAD,
  SwiggySampleAdapter,
  adapterFor,
  manualDeliveryOrder,
} from '../src/modules/aggregators.ts';

test('sample adapter maps the recorded payload into a normalized order', () => {
  const adapter = new SwiggySampleAdapter();
  const order = adapter.parseOrder(SWIGGY_SAMPLE_PAYLOAD);
  assert.equal(order.partner, 'swiggy');
  assert.equal(order.partnerOrderId, 'SWG-1001');
  assert.equal(order.customerName, 'Asha Rao');
  assert.deepEqual(order.lines, [
    { name: 'Paneer Butter Masala', qty: 1, priceInr: 240 },
    { name: 'Garlic Naan', qty: 2, priceInr: 60 },
  ]);
  assert.equal(order.totalInr, 360);
});

test('malformed payload throws naming the missing field', () => {
  const adapter = new SwiggySampleAdapter();
  assert.throws(() => adapter.parseOrder({}), /order_id/);
  assert.throws(() => adapter.parseOrder({ order_id: 'X' }), /customer/);
  assert.throws(
    () => adapter.parseOrder({ order_id: 'X', customer: { name: 'A' } }),
    /items/,
  );
  assert.throws(
    () =>
      adapter.parseOrder({
        order_id: 'X',
        customer: { name: 'A' },
        items: [{ name: 'Naan', qty: 1 }],
      }),
    /price_inr/,
  );
  assert.throws(
    () =>
      adapter.parseOrder({
        order_id: 'X',
        customer: { name: 'A' },
        items: [{ name: 'Naan', qty: 1, price_inr: 60 }],
      }),
    /total_inr/,
  );
});

test('adapterFor resolves registered partners and rejects unknown ones', () => {
  assert.equal(adapterFor('swiggy').partner, 'swiggy');
  assert.ok(ADAPTERS.length >= 1);
  assert.throws(() => adapterFor('zomato'), /no adapter/);
});

test('manual entry with no aggregator access uses the delivery order flow', () => {
  // A non-delivery manual entry is rejected: manual aggregator entry is delivery-only.
  assert.throws(
    () => manualDeliveryOrder({ type: 'pickup', lines: [], customer: { name: 'A', phone: '1' } }),
    /delivery/,
  );
  // A delivery manual entry is routed through placeOnlineOrder (delivery flow):
  // it fails on cart validation here because the cart is empty, proving it
  // reached the shared delivery order creation path.
  assert.throws(
    () =>
      manualDeliveryOrder({
        type: 'delivery',
        lines: [],
        customer: { name: 'A', phone: '1' },
        address: { text: '1 Main St', lat: 12.97, lng: 77.59 },
      }),
    /Cart is empty/,
  );
});
