// US0431: tests for menu items and station mapping (epic MF043 / E4).
// Run: node --test tests/menu-station.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createMenuItem,
  stationIdForMenuItem,
  isAvailableFor,
  availabilityFor,
  UnknownStationError,
  loadMenu,
  saveMenu,
  MENU_FILE,
} from '../src/modules/menu.ts';
import {
  STATION_IDS,
  defaultStations,
  loadStations,
  saveStations,
  STATIONS_FILE,
} from '../src/modules/stations.ts';
import { ORDER_TYPES } from '../src/modules/orders.ts';
import { loadKitchenConfig } from '../src/modules/kitchen.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const stations = defaultStations();

test('create a menu item named Test Curry with station curry and price 350; station lookup returns curry', () => {
  const item = createMenuItem(
    { id: 'test-curry', name: 'Test Curry', price: 350, stationId: 'curry' },
    stations,
  );
  assert.equal(item.name, 'Test Curry');
  assert.equal(item.price, 350);
  assert.equal(stationIdForMenuItem(item, stations), 'curry');
});

test('availability dine-in and takeaway true, delivery and online false are explicit and correct', () => {
  const item = createMenuItem(
    {
      id: 'test-avail',
      name: 'Test Avail',
      price: 100,
      stationId: 'grill',
      availability: { 'dine-in': true, takeaway: true, delivery: false, online: false },
    },
    stations,
  );
  assert.deepEqual(item.availability, {
    'dine-in': true,
    takeaway: true,
    delivery: false,
    online: false,
  });
  assert.equal(isAvailableFor(item, 'dine-in'), true);
  assert.equal(isAvailableFor(item, 'takeaway'), true);
  assert.equal(isAvailableFor(item, 'delivery'), false);
  assert.equal(isAvailableFor(item, 'online'), false);
});

test('availability can also be given as an order-type list', () => {
  assert.deepEqual(availabilityFor(['dine-in', 'takeaway']), {
    'dine-in': true,
    takeaway: true,
    delivery: false,
    online: false,
  });
  const item = createMenuItem(
    { id: 'x', name: 'X', price: 10, stationId: 'curry', availability: ['online'] },
    stations,
  );
  assert.equal(isAvailableFor(item, 'online'), true);
  assert.equal(isAvailableFor(item, 'dine-in'), false);
});

test('a menu item mapped to an unknown station throws an error', () => {
  assert.throws(
    () => createMenuItem({ id: 'bad', name: 'Bad', price: 50, stationId: 'no-such-station' }, stations),
    (err: unknown) => err instanceof UnknownStationError && /Unknown kitchen station/.test((err as Error).message),
  );
  assert.throws(
    () => stationIdForMenuItem({ stationId: 'no-such-station' }, stations),
    UnknownStationError,
  );
});

test('all four order types are represented in availability', () => {
  assert.deepEqual([...ORDER_TYPES].sort(), ['delivery', 'dine-in', 'online', 'takeaway']);
  const item = createMenuItem({ id: 'all', name: 'All', price: 1, stationId: 'beverages' }, stations);
  assert.deepEqual(Object.keys(item.availability).sort(), ['delivery', 'dine-in', 'online', 'takeaway']);
});

test('E3-S1 kitchen station definitions remain intact', () => {
  assert.deepEqual(
    stations.map((s) => s.id),
    [...STATION_IDS],
  );
  const config = loadKitchenConfig(path.join(process.cwd(), 'data'));
  assert.deepEqual(
    config.stations.map((s) => s.id),
    ['tandoor', 'curry', 'chinese-wok', 'grill', 'dosa-tiffin', 'beverages', 'desserts'],
  );
});

test('menu and stations persistence helpers round-trip through JSON data files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dineflow-us0431-'));
  const item = createMenuItem(
    { id: 'persist-1', name: 'Persist Curry', price: 350, stationId: 'curry', availability: ['dine-in', 'takeaway'] },
    stations,
  );
  saveMenu([item], dir);
  saveStations(stations, dir);
  assert.ok(fs.existsSync(path.join(dir, MENU_FILE)));
  assert.ok(fs.existsSync(path.join(dir, STATIONS_FILE)));
  const loadedItems = loadMenu(dir);
  assert.equal(loadedItems.length, 1);
  assert.equal(loadedItems[0].name, 'Persist Curry');
  assert.equal(stationIdForMenuItem(loadedItems[0], loadStations(dir)), 'curry');
  fs.rmSync(dir, { recursive: true, force: true });
});
