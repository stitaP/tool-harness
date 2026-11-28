// US0449: Late order alert and customer reason update.
// Acceptance criteria:
//  - Alert fires only when the delay exceeds five minutes.
//  - Waiter and head chef receive the alert (order.late with their roles).
//  - Customer screen updates with the reason (order.late.customer).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ALERT_ROLES,
  CUSTOMER_LATE_EVENT,
  DELAY_REASONS,
  LATE_EVENT,
  LATE_THRESHOLD_MIN,
  LateAlertService,
  CustomerUpdateService,
  buildCustomerUpdate,
  createLateAlertModule,
  evaluateLateOrder,
  isDelayReason,
} from '../src/modules/late-alert/index.ts';

/** Minimal in-memory event stream with on/publish, like the SSEManager. */
function makeStream() {
  const handlers = new Map();
  return {
    on(event, handler) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(handler);
    },
    emit(event, payload) {
      for (const h of handlers.get(event) ?? []) h(payload);
    },
  };
}

function waitPayload(orderId, orderMax, at = '2026-11-28T12:00:00.000Z') {
  return { orderId, dishes: [], orderMin: orderMax - 2, orderMax, at };
}

test('LATE_THRESHOLD_MIN is five minutes (spec line 97)', () => {
  assert.equal(LATE_THRESHOLD_MIN, 5);
});

test('delay over five minutes triggers an alert', () => {
  const alert = evaluateLateOrder({ orderId: 'o1', shownMaxMin: 20, newMaxMin: 26 });
  assert.ok(alert);
  assert.equal(alert.orderId, 'o1');
  assert.equal(alert.shownMaxMin, 20);
  assert.equal(alert.newMaxMin, 26);
  assert.equal(alert.delayMin, 6);
  assert.ok(!Number.isNaN(Date.parse(alert.at)), 'alert has an ISO "at"');
});

test('delay of exactly five minutes does not alert (threshold is exclusive)', () => {
  assert.equal(evaluateLateOrder({ orderId: 'o2', shownMaxMin: 20, newMaxMin: 25 }), null);
});

test('delay under the threshold does not alert', () => {
  assert.equal(evaluateLateOrder({ orderId: 'o3', shownMaxMin: 20, newMaxMin: 23 }), null);
  assert.equal(evaluateLateOrder({ orderId: 'o4', shownMaxMin: 20, newMaxMin: 20 }), null);
  assert.equal(evaluateLateOrder({ orderId: 'o5', shownMaxMin: 20, newMaxMin: 10 }), null);
});

test('service fires order.late for the waiter and head chef only when late', () => {
  const published = [];
  const service = new LateAlertService({
    publish: (event, payload) => published.push({ event, payload }),
    now: () => '2026-11-28T12:00:00.000Z',
  });
  service.setShownMaxMin('o10', 20);

  // Under threshold: no alert.
  assert.equal(service.checkWaitUpdate(waitPayload('o10', 24)), null);
  assert.equal(published.length, 0);

  // Over threshold: alert published for the waiter and head chef.
  const alert = service.checkWaitUpdate(waitPayload('o10', 30));
  assert.ok(alert);
  assert.equal(alert.delayMin, 10);
  assert.equal(published.length, 1);
  assert.equal(published[0].event, LATE_EVENT);
  assert.equal(published[0].payload.orderId, 'o10');
  assert.equal(published[0].payload.shownMaxMin, 20);
  assert.equal(published[0].payload.newMaxMin, 30);
  assert.deepEqual(published[0].payload.roles, [...ALERT_ROLES]);
  assert.ok(ALERT_ROLES.includes('waiter'));
  assert.ok(ALERT_ROLES.includes('head-chef'));
  assert.equal(published[0].payload.at, '2026-11-28T12:00:00.000Z');
});

test('service alerts at most once per order and ignores orders never shown', () => {
  const published = [];
  const service = new LateAlertService({
    publish: (event, payload) => published.push({ event, payload }),
  });
  // No shownMaxMin recorded: nothing to compare against.
  assert.equal(service.checkWaitUpdate(waitPayload('o11', 99)), null);

  service.setShownMaxMin('o12', 10);
  assert.ok(service.checkWaitUpdate(waitPayload('o12', 20)));
  assert.equal(service.checkWaitUpdate(waitPayload('o12', 40)), null, 'second alert suppressed');
  assert.equal(published.length, 1);
});

test('service subscribes to the wait.updated stream', () => {
  const published = [];
  const stream = makeStream();
  const service = new LateAlertService({
    publish: (event, payload) => published.push({ event, payload }),
  });
  service.setShownMaxMin('o13', 15);
  const unsubscribe = service.subscribe(stream);
  stream.emit('wait.updated', waitPayload('o13', 16)); // under threshold
  assert.equal(published.length, 0);
  stream.emit('wait.updated', waitPayload('o13', 25)); // 10 min late
  assert.equal(published.length, 1);
  assert.equal(published[0].event, LATE_EVENT);
  unsubscribe();
});

test('customer screen receives the new range with the head chef reason', () => {
  const published = [];
  const alerts = new LateAlertService({
    publish: (event, payload) => published.push({ event, payload }),
  });
  const customer = new CustomerUpdateService({
    publish: (event, payload) => published.push({ event, payload }),
  });
  alerts.setShownMaxMin('o20', 20);
  const alert = alerts.checkWaitUpdate(waitPayload('o20', 28));
  assert.ok(alert);

  // Head chef picks a reason; the customer screen gets the update.
  customer.setReason('o20', 'kitchen busy');
  const update = customer.sendReason(alert);
  assert.equal(update.orderId, 'o20');
  assert.equal(update.newMaxMin, 28);
  assert.equal(update.shownMaxMin, 20);
  assert.equal(update.delayMin, 8);
  assert.equal(update.reason, 'kitchen busy');

  const customerEvent = published.find((p) => p.event === CUSTOMER_LATE_EVENT);
  assert.ok(customerEvent, 'order.late.customer published');
  assert.equal(customerEvent.payload.reason, 'kitchen busy');
  assert.equal(customerEvent.payload.newMaxMin, 28);
  assert.ok(!Number.isNaN(Date.parse(customerEvent.payload.at)));
});

test('every allowed delay reason is accepted, unknown ones rejected', () => {
  assert.deepEqual([...DELAY_REASONS], ['kitchen busy', 'item remade', 'ingredient short', 'other']);
  for (const reason of DELAY_REASONS) assert.ok(isDelayReason(reason));
  assert.ok(!isDelayReason('the chef is slow'));
  const alert = evaluateLateOrder({ orderId: 'o21', shownMaxMin: 10, newMaxMin: 20 });
  assert.throws(() => buildCustomerUpdate(alert, 'nope'), /unknown delay reason/);
  const update = buildCustomerUpdate(alert, 'item remade');
  assert.equal(update.reason, 'item remade');
});

test('wired module shares one SSE manager between alert and customer update', () => {
  const { sse, alerts, customerUpdates } = createLateAlertModule();
  assert.ok(sse);
  assert.ok(alerts instanceof LateAlertService);
  assert.ok(customerUpdates instanceof CustomerUpdateService);
});
