// US0445: Own-delivery service area (six kilometer radius) — radius setup,
// rider GPS distance to the store, order eligibility and rider dispatch.
//
// REUSE FIRST: distance math and the restaurant point come from the tested
// src/modules/online-orders.ts (haversineKm, loadRestaurantLocation,
// DELIVERY_RADIUS_KM, DELIVERY_CONFIG_FILE); rider dispatch reuses the tested
// DeliveryTracker from src/modules/tracking.ts (US0443). The geofence idea is
// adapted from the owner's earlier project
//   oat-and-ember-bakes/src/modules/geofences.ts (Traccar circle geofence)
// but here the "geofence" is a plain haversine circle around the restaurant
// point in src/config/delivery.json — DECIDED: straight-line distance, within
// 6 km is allowed, tests stub rider GPS (no live Traccar).
//
// Live events (DECIDED): SSEManager from src/modules/events.ts,
//   delivery.radius  { radiusKm, at }            after the radius is saved
//   delivery.eligible { orderId, eligible, distanceKm, at }
//   delivery.status  { orderId, riderId, status, at }  (published by the tracker)

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createSSEManager, type SSEManager } from './events.ts';
import {
  DELIVERY_CONFIG_FILE,
  DELIVERY_RADIUS_KM,
  haversineKm,
  loadRestaurantLocation,
  type GeoPoint,
} from './online-orders.ts';
import { DeliveryTracker } from './tracking.ts';

export const RADIUS_CONFIG_FILE = DELIVERY_CONFIG_FILE;
export const RADIUS_SAVED_EVENT = 'delivery.radius';
export const ELIGIBILITY_EVENT = 'delivery.eligible';
export const DEFAULT_RADIUS_KM = DELIVERY_RADIUS_KM; // 6 km

export interface DeliveryConfigShape {
  schemaVersion: number;
  kind: string;
  radiusKm: number;
  restaurant: GeoPoint;
}

export interface EligibilityResult {
  orderId: string;
  eligible: boolean;
  distanceKm: number;
  radiusKm: number;
  at: string;
}

/** Per-file in-process lock (promise chain) so two apps cannot lose an update. */
function createLock() {
  let chain: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T> | T): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

function readConfig(file: string): DeliveryConfigShape {
  if (!existsSync(file)) {
    return {
      schemaVersion: 1,
      kind: 'delivery-config',
      radiusKm: DEFAULT_RADIUS_KM,
      restaurant: { lat: 0, lng: 0 },
    };
  }
  return JSON.parse(readFileSync(file, 'utf8')) as DeliveryConfigShape;
}

/** Write-to-temp-then-rename so readers never see a half-written file. */
function writeConfig(file: string, data: DeliveryConfigShape): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2));
  renameSync(tmp, file);
}

/** Current delivery radius in km (default 6). */
export function loadRadiusKm(configPath: string = RADIUS_CONFIG_FILE): number {
  const km = readConfig(configPath).radiusKm;
  return typeof km === 'number' && km > 0 ? km : DEFAULT_RADIUS_KM;
}

/**
 * Step 1 — set the delivery radius (six kilometers by default).
 * Restoring the previous value is just saveRadiusKm(previous).
 */
export async function saveRadiusKm(
  radiusKm: number,
  opts: { configPath?: string; sse?: SSEManager; publish?: (event: string, payload: Record<string, unknown>) => void } = {},
): Promise<number> {
  if (!Number.isFinite(radiusKm) || radiusKm <= 0) {
    throw new Error('radiusKm must be a positive number');
  }
  const file = opts.configPath ?? RADIUS_CONFIG_FILE;
  const publish =
    opts.publish ??
    ((event, payload) => (opts.sse ?? createSSEManager()).publishJson(event, payload));
  const lock = createLock();
  return lock(() => {
    const config = readConfig(file);
    config.radiusKm = radiusKm;
    writeConfig(file, config);
    publish(RADIUS_SAVED_EVENT, { radiusKm, at: new Date().toISOString() });
    return radiusKm;
  });
}

/** Straight-line distance in km from the restaurant to a point. */
export function distanceFromRestaurant(
  point: GeoPoint,
  configPath: string = RADIUS_CONFIG_FILE,
): number {
  return haversineKm(loadRestaurantLocation(configPath), point);
}

/** True when the point is inside the configured delivery circle. */
export function isWithinRadius(
  point: GeoPoint,
  opts: { radiusKm?: number; configPath?: string } = {},
): boolean {
  const configPath = opts.configPath ?? RADIUS_CONFIG_FILE;
  const radiusKm = opts.radiusKm ?? loadRadiusKm(configPath);
  return distanceFromRestaurant(point, configPath) <= radiusKm;
}

/**
 * Step 3 — mark an order eligible or not: the drop-off point must be within
 * the delivery radius of the restaurant.
 */
export async function checkOrderEligibility(
  orderId: string,
  dropOff: GeoPoint,
  opts: { configPath?: string; sse?: SSEManager; publish?: (event: string, payload: Record<string, unknown>) => void } = {},
): Promise<EligibilityResult> {
  if (!orderId) throw new Error('checkOrderEligibility needs orderId');
  const configPath = opts.configPath ?? RADIUS_CONFIG_FILE;
  const radiusKm = loadRadiusKm(configPath);
  const distanceKm = distanceFromRestaurant(dropOff, configPath);
  const eligible = distanceKm <= radiusKm;
  const result: EligibilityResult = {
    orderId,
    eligible,
    distanceKm,
    radiusKm,
    at: new Date().toISOString(),
  };
  const publish =
    opts.publish ??
    ((event, payload) => (opts.sse ?? createSSEManager()).publishJson(event, payload));
  publish(ELIGIBILITY_EVENT, { ...result });
  return result;
}

/** Step 2 — rider GPS distance to the store, in km. */
export function riderDistanceKm(
  riderPosition: GeoPoint,
  configPath: string = RADIUS_CONFIG_FILE,
): number {
  return distanceFromRestaurant(riderPosition, configPath);
}

/**
 * Steps 2 + 4 — dispatch an available rider: the rider's current GPS position
 * must be within the serviceable area, then the order is assigned to the
 * rider through the US0443 DeliveryTracker (status -> "assigned").
 */
export async function dispatchRider(
  tracker: Pick<DeliveryTracker, 'assignRider'>,
  orderId: string,
  riderId: string,
  riderPosition: GeoPoint,
  opts: { configPath?: string; pickupReadyAt?: string | null } = {},
): Promise<{ dispatched: boolean; distanceKm: number; state?: unknown }> {
  if (!orderId || !riderId) throw new Error('dispatchRider needs orderId and riderId');
  const configPath = opts.configPath ?? RADIUS_CONFIG_FILE;
  const distanceKm = riderDistanceKm(riderPosition, configPath);
  if (!isWithinRadius(riderPosition, { configPath })) {
    return { dispatched: false, distanceKm };
  }
  const state = await tracker.assignRider(orderId, riderId, opts.pickupReadyAt ?? null);
  return { dispatched: true, distanceKm, state };
}
