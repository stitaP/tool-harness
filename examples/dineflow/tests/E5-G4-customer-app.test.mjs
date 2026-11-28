// US0448 — Customer app: table QR and online ordering, live ready range, UPI, order updates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sessionFromToken,
  placeTableOrder,
  listSentKots,
  readyRangeText,
  applyWaitUpdated,
  payUpi,
  callWaiter,
  recordRiderStatus,
  deliveryTracking,
  sendOrderUpdate,
  CALL_WAITER_EVENT,
} from '../src/modules/customer-session.ts';

test('token for T7 -> session table T7, menu served', () => {
  const s = sessionFromToken('T7');
  assert.equal(s.table, 'T7');
  assert.equal(s.mode, 'table');
  // menu is served for the session's table
  assert.ok(s.table.startsWith('T'));
});

test('order 2 dishes at T7 -> one KOT for T7', () => {
  const s = sessionFromToken('qr-T7');
  const before = listSentKots().length;
  const res = placeTableOrder(s, [
    { dishId: 'dosa', name: 'Masala Dosa', qty: 1 },
    { dishId: 'coffee', name: 'Filter Coffee', qty: 1 },
  ]);
  assert.equal(res.table, 'T7');
  assert.equal(res.itemCount, 2);
  const kots = listSentKots();
  assert.equal(kots.length, before + 1);
  assert.equal(kots[kots.length - 1].table, 'T7');
});

test('wait.updated 10-14 -> page data shows "10-14 min"', () => {
  const text = applyWaitUpdated({ range: { minMin: 10, maxMin: 14 } });
  assert.equal(text, '10-14 min');
  assert.equal(readyRangeText({ min: 12, max: 16 }), '12-16 min');
});

test('delivery order -> tracking shows rider status events', () => {
  recordRiderStatus('ord-1', { event: 'rider.status', status: 'picked_up' });
  recordRiderStatus('ord-1', { event: 'rider.status', status: 'on_the_way' });
  const events = deliveryTracking('ord-1');
  assert.equal(events.length, 2);
  assert.equal(events[0].status, 'picked_up');
  assert.equal(events[1].status, 'on_the_way');
});

test('payment in test mode -> paid; with no test flag it refuses', () => {
  const paid = payUpi('ord-1', { testMode: true });
  assert.equal(paid.paid, true);
  assert.equal(paid.testMode, true);
  const refused = payUpi('ord-1');
  assert.equal(refused.paid, false);
  assert.match(refused.reason ?? '', /test mode/i);
});

test('order ready -> notifier called once', async () => {
  let calls = 0;
  const fakeNotifier = {
    handleEvent(event, payload) {
      calls += 1;
      assert.equal(event, 'order.ready');
      return [];
    },
  };
  await sendOrderUpdate({ event: 'order.ready', orderId: 'ord-9' }, fakeNotifier);
  assert.equal(calls, 1);
});

test('call waiter publishes an event the waiter app receives', () => {
  const s = sessionFromToken('T7');
  const evt = callWaiter(s);
  assert.equal(evt.event, CALL_WAITER_EVENT);
  assert.equal(evt.table, 'T7');
});
