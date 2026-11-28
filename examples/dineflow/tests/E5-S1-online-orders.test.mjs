// US0441: tests for the online ordering back end (pickup + delivery).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  onlineMenu,
  validateCart,
  placeOnlineOrder,
  haversineKm,
  DELIVERY_RADIUS_KM,
  handleOnlineMenu,
  handleOnlineOrders,
} from '../src/modules/online-orders.ts';

// Visakhapatnam restaurant location used by the tests (per the card's DECIDED).
const RESTAURANT = { lat: 17.6868, lng: 83.2185 };
// A point ~8 km away from the restaurant (outside the 6 km radius).
const FAR_POINT = { lat: 17.7568, lng: 83.2185 };

function makeDir() {
  const dir = mkdtempSync(join(tmpdir(), 'online-orders-'));
  // `dir` is used as the data dir: loadMenu(dir) reads <dir>/menu.json.
  writeFileSync(
    join(dir, 'menu.json'),
    JSON.stringify({
      items: [
        { id: 'M1', name: 'Idli Sambar', price: 60, available: true, availability: { online: true, 'dine-in': true, takeaway: true, delivery: true } },
        { id: 'M2', name: 'Masala Dosa', price: 90, available: true, availability: { online: true, 'dine-in': true, takeaway: true, delivery: true } },
        { id: 'M3', name: 'Secret Chef Special', price: 500, available: false, availability: { online: false, 'dine-in': true, takeaway: false, delivery: false } },
      ],
    }),
  );
  mkdirSync(join(dir, 'src', 'config'), { recursive: true });
  writeFileSync(
    join(dir, 'src', 'config', 'delivery.json'),
    JSON.stringify({ radiusKm: 6, restaurant: RESTAURANT }),
  );
  return dir;
}

function fakeBook(dir) {
  const created = [];
  return {
    created,
    create(input) {
      const order = { id: `ONL-${created.length + 1}`, ...input };
      created.push(order);
      return order;
    },
  };
}

function fakeRes() {
  return {
    statusCode: 0,
    body: null,
    writeHead(status) {
      this.statusCode = status;
    },
    end(payload) {
      this.body = payload ? JSON.parse(payload) : null;
    },
  };
}

function fakeReq(method, body) {
  return {
    method,
    url: '/api/online/orders',
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(JSON.stringify(body));
    },
  };
}

test('GET /api/online/menu lists only available items with id, name and price', async () => {
  const dir = makeDir();
  try {
    const res = fakeRes();
    await handleOnlineMenu({ method: 'GET', url: '/api/online/menu' }, res, { dir });
    assert.equal(res.statusCode, 200);
    const ids = res.body.items.map((i) => i.id);
    assert.deepEqual(ids.sort(), ['M1', 'M2']);
    assert.ok(!ids.includes('M3'), 'unavailable item must not be listed');
    for (const item of res.body.items) {
      assert.equal(typeof item.id, 'string');
      assert.equal(typeof item.name, 'string');
      assert.equal(typeof item.price, 'number');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('onlineMenu() with one unavailable item does not list it', () => {
  const dir = makeDir();
  try {
    const menu = onlineMenu(dir);
    assert.equal(menu.length, 2);
    assert.ok(menu.every((m) => m.id !== 'M3'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pickup order of 2 items creates one order and publishes order.created', () => {
  const dir = makeDir();
  try {
    const book = fakeBook(dir);
    const events = [];
    const result = placeOnlineOrder(
      {
        type: 'pickup',
        lines: [
          { itemId: 'M1', qty: 2 },
          { itemId: 'M2', qty: 1 },
        ],
        customer: { name: 'Asha', phone: '9000000001' },
      },
      { dir, restaurant: RESTAURANT, book, publish: (e, p) => events.push([e, p]) },
    );
    assert.equal(book.created.length, 1, 'exactly one order must be created');
    assert.equal(book.created[0].type, 'pickup');
    assert.equal(book.created[0].items.length, 2);
    assert.equal(result.orderId, book.created[0].id);
    assert.equal(result.deliveryFeeInr, 0);
    assert.equal(result.totalInr, 2 * 60 + 90);
    assert.equal(events.length, 1);
    assert.equal(events[0][0], 'order.created');
    assert.equal(events[0][1].orderId, result.orderId);
    assert.ok(typeof events[0][1].at === 'string' && !Number.isNaN(Date.parse(events[0][1].at)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('delivery 8 km away is refused with 400 "outside delivery area"', async () => {
  const dir = makeDir();
  try {
    const km = haversineKm(RESTAURANT, FAR_POINT);
    assert.ok(km > DELIVERY_RADIUS_KM, `test point must be > ${DELIVERY_RADIUS_KM} km away (got ${km.toFixed(2)})`);
    const book = fakeBook(dir);
    const res = fakeRes();
    await handleOnlineOrders(
      fakeReq('POST', {
        type: 'delivery',
        lines: [{ itemId: 'M1', qty: 1 }],
        customer: { name: 'Asha', phone: '9000000001' },
        address: { text: 'Somewhere far', lat: FAR_POINT.lat, lng: FAR_POINT.lng },
      }),
      res,
      { dir, restaurant: RESTAURANT, book },
    );
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /outside delivery area/i);
    assert.equal(book.created.length, 0, 'no order may be created outside the radius');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('delivery inside the radius succeeds and adds a delivery fee', () => {
  const dir = makeDir();
  try {
    const book = fakeBook(dir);
    const near = { lat: RESTAURANT.lat + 0.01, lng: RESTAURANT.lng }; // ~1.1 km
    const result = placeOnlineOrder(
      {
        type: 'delivery',
        lines: [{ itemId: 'M1', qty: 1 }],
        customer: { name: 'Asha', phone: '9000000001' },
        address: { text: 'Nearby', lat: near.lat, lng: near.lng },
      },
      { dir, restaurant: RESTAURANT, book, publish: () => {} },
    );
    assert.equal(book.created.length, 1);
    assert.equal(book.created[0].type, 'delivery');
    assert.ok(result.deliveryFeeInr >= 0);
    assert.equal(result.totalInr, 60 + result.deliveryFeeInr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unknown item id X99 is refused with 400', async () => {
  const dir = makeDir();
  try {
    const res = fakeRes();
    await handleOnlineOrders(
      fakeReq('POST', {
        type: 'pickup',
        lines: [{ itemId: 'X99', qty: 1 }],
        customer: { name: 'Asha', phone: '9000000001' },
      }),
      res,
      { dir, restaurant: RESTAURANT, book: fakeBook(dir) },
    );
    assert.equal(res.statusCode, 400);
    assert.ok(res.body.error, 'error message must be present');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('validateCart rejects an empty cart and bad quantities', () => {
  const dir = makeDir();
  try {
    assert.throws(() => validateCart([], dir), /empty/i);
    assert.throws(() => validateCart([{ itemId: 'M1', qty: 0 }], dir), /quantity/i);
    assert.throws(() => validateCart([{ itemId: 'X99', qty: 1 }], dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
