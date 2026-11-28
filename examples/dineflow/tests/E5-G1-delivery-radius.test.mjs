// US0445: Delivery within six kilometer radius — tests.
// Check: node --test tests/E5-G1-delivery-radius.test.mjs
// Rider GPS is stubbed (DECIDED: no live Traccar); the restaurant point comes
// from a temp src/config/delivery.json written by the test.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const {
  DEFAULT_RADIUS_KM,
  RADIUS_SAVED_EVENT,
  ELIGIBILITY_EVENT,
  loadRadiusKm,
  saveRadiusKm,
  distanceFromRestaurant,
  isWithinRadius,
  checkOrderEligibility,
  riderDistanceKm,
  dispatchRider,
} = await import('../src/modules/deliveryRadius.ts');
const { DeliveryTracker } = await import('../src/modules/tracking.ts');

// Restaurant at (12.9716, 77.5946) — Bengaluru. 6 km circle around it.
const RESTAURANT = { lat: 12.9716, lng: 77.5946 };
// ~2.2 km away (inside 6 km).
const NEAR_POINT = { lat: 12.99, lng: 77.6 };
// ~11 km away (outside 6 km).
const FAR_POINT = { lat: 13.07, lng: 77.6 };

let dir;
let configPath;
let trackingPath;
let events;

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'e5g1-'));
  mkdirSync(join(dir, 'src/config'), { recursive: true });
  mkdirSync(join(dir, 'data'), { recursive: true });
  configPath = join(dir, 'src/config/delivery.json');
  trackingPath = join(dir, 'data/delivery-tracking.json');
  writeFileSync(
    configPath,
    JSON.stringify({ schemaVersion: 1, kind: 'delivery-config', radiusKm: 6, restaurant: RESTAURANT }),
  );
  events = [];
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

const publish = (event, payload) => events.push({ event, payload });

test('six kilometer radius is saved', async () => {
  assert.equal(DEFAULT_RADIUS_KM, 6);
  const saved = await saveRadiusKm(6, { configPath, publish });
  assert.equal(saved, 6);
  assert.equal(loadRadiusKm(configPath), 6);
  const last = events.at(-1);
  assert.equal(last.event, RADIUS_SAVED_EVENT);
  assert.equal(last.payload.radiusKm, 6);
  assert.ok(typeof last.payload.at === 'string');
});

test('order beyond radius is rejected', async () => {
  const result = await checkOrderEligibility('ORD-FAR', FAR_POINT, { configPath, publish });
  assert.equal(result.eligible, false);
  assert.equal(result.radiusKm, 6);
  assert.ok(result.distanceKm > 6);
  const last = events.at(-1);
  assert.equal(last.event, ELIGIBILITY_EVENT);
  assert.equal(last.payload.orderId, 'ORD-FAR');
  assert.equal(last.payload.eligible, false);
});

test('order inside radius is eligible', async () => {
  const result = await checkOrderEligibility('ORD-NEAR', NEAR_POINT, { configPath, publish });
  assert.equal(result.eligible, true);
  assert.ok(result.distanceKm <= 6);
});

test('rider within radius is dispatched and status updates to rider', async () => {
  const tracker = new DeliveryTracker({ file: trackingPath });
  const distanceKm = riderDistanceKm(NEAR_POINT, configPath);
  assert.ok(distanceKm <= 6);
  assert.ok(isWithinRadius(NEAR_POINT, { configPath }));

  const result = await dispatchRider(tracker, 'ORD-NEAR', 'RIDER-1', NEAR_POINT, { configPath });
  assert.equal(result.dispatched, true);
  assert.ok(result.distanceKm <= 6);

  const state = result.state;
  assert.equal(state.riderId, 'RIDER-1');
  assert.equal(state.status, 'assigned');
});

test('rider outside radius is not dispatched', async () => {
  const tracker = new DeliveryTracker({ file: trackingPath });
  const result = await dispatchRider(tracker, 'ORD-FAR', 'RIDER-2', FAR_POINT, { configPath });
  assert.equal(result.dispatched, false);
  assert.ok(result.distanceKm > 6);
});

test('distance from restaurant uses haversine', () => {
  const km = distanceFromRestaurant(RESTAURANT, configPath);
  assert.ok(Math.abs(km) < 1e-9);
  assert.ok(distanceFromRestaurant(FAR_POINT, configPath) > 6);
});

test('undo: restoring the previous radius value', async () => {
  await saveRadiusKm(6, { configPath, publish });
  await saveRadiusKm(4, { configPath, publish });
  assert.equal(loadRadiusKm(configPath), 4);
  await saveRadiusKm(6, { configPath, publish }); // restore
  assert.equal(loadRadiusKm(configPath), 6);
});
