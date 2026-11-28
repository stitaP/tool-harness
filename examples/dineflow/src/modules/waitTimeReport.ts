// US0439: Owner live wait time report — aggregates active order wait times,
// kitchen station readiness and wait-time accuracy, and publishes the report
// over the SSE channel (wait.updated events from US0434, reports.waitAccuracy
// inputs from US0435).
//
// Plain TypeScript, no dependencies. Node runs this .ts file directly.

import { SSEManager } from './events.ts';
import type { CookQueueState, QueuedDish } from './kitchenQueue.ts';
import { WAIT_UPDATED_EVENT, type WaitUpdatedPayload } from './wait-time.ts';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** SSE event name the owner wait-times screen subscribes to. */
export const WAIT_REPORT_EVENT = 'report.waitTime';

/** A station counts as ready when its remaining load is at most this many minutes. */
export const STATION_READY_LOAD_MIN = 5;

/** Minutes of lateness tolerance used for the wait-accuracy metric (spec line 97: 5 minutes). */
export const LATE_TOLERANCE_MIN = 5;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One active order's live wait as shown on the owner report. */
export interface ActiveOrderWait {
  orderId: string;
  table: string;
  dishCount: number;
  queuedCount: number;
  cookingCount: number;
  /** ISO timestamp of the earliest estimated ready time across the order's dishes. */
  estimatedReadyAt: string;
  /** Minutes from `now` until estimatedReadyAt (never negative). */
  waitMinutes: number;
  status: 'queued' | 'cooking' | 'mixed';
}

/** Kitchen station readiness row. */
export interface StationReadiness {
  stationId: string;
  name: string;
  queued: number;
  cooking: number;
  /** Sum of standard prep minutes of queued dishes (load estimate). */
  loadMinutes: number;
  ready: boolean;
}

/** Wait-time accuracy metric (reports.waitAccuracy input from US0435). */
export interface WaitAccuracy {
  compared: number;
  withinTolerance: number;
  lateCount: number;
  /** 0..100; null when nothing has been compared yet. */
  accuracyPct: number | null;
}

/** The full live wait time report. */
export interface WaitTimeReport {
  kind: 'waitTimeReport';
  generatedAt: string;
  activeOrderCount: number;
  activeOrders: ActiveOrderWait[];
  stations: StationReadiness[];
  waitAccuracy: WaitAccuracy;
}

/** Minimal station descriptor accepted by the report builder. */
export interface StationInput {
  id: string;
  name: string;
  /** Standard prep minutes per queued dish on this station (load weight). */
  prepMinutes?: number;
}

/** Minimal active-order descriptor accepted by the report builder. */
export interface ActiveOrderInput {
  orderId: string;
  table?: string;
  /** Dish ids belonging to this order that are still in the cook queues. */
  dishIds: string[];
}

// ---------------------------------------------------------------------------
// Wait accuracy tracking (reports.waitAccuracy)
// ---------------------------------------------------------------------------

interface AccuracyTracker {
  compared: number;
  withinTolerance: number;
  lateCount: number;
}

function emptyTracker(): AccuracyTracker {
  return { compared: 0, withinTolerance: 0, lateCount: 0 };
}

/**
 * Fold one wait.updated payload into the accuracy tracker. The payload carries
 * the predicted ready time and (once the order is done) the actual ready time.
 */
export function trackWaitEvent(tracker: AccuracyTracker, payload: WaitUpdatedPayload & { actualReadyAt?: string }, now: string = new Date().toISOString()): AccuracyTracker {
  const predicted = Date.parse(payload.estimatedReadyAt ?? '');
  const actual = Date.parse(payload.actualReadyAt ?? '');
  if (Number.isNaN(predicted) || Number.isNaN(actual)) return tracker;
  tracker.compared += 1;
  const diffMin = (actual - predicted) / 60000;
  if (diffMin > LATE_TOLERANCE_MIN) tracker.lateCount += 1;
  if (Math.abs(diffMin) <= LATE_TOLERANCE_MIN) tracker.withinTolerance += 1;
  void now;
  return tracker;
}

/** Render a tracker as the public WaitAccuracy metric. */
export function waitAccuracyOf(tracker: AccuracyTracker): WaitAccuracy {
  return {
    compared: tracker.compared,
    withinTolerance: tracker.withinTolerance,
    lateCount: tracker.lateCount,
    accuracyPct: tracker.compared === 0 ? null : Math.round((tracker.withinTolerance / tracker.compared) * 1000) / 10,
  };
}

// ---------------------------------------------------------------------------
// Report building
// ---------------------------------------------------------------------------

function dishStatus(dish: QueuedDish): 'queued' | 'cooking' {
  return dish.status === 'cooking' ? 'cooking' : 'queued';
}

/**
 * Aggregate active order wait times from the shared cook queue state.
 * Orders whose dishes are all done simply do not appear (they are not active).
 */
export function activeOrderWaits(
  orders: ActiveOrderInput[],
  queueState: CookQueueState,
  now: string = new Date().toISOString(),
): ActiveOrderWait[] {
  const nowMs = Date.parse(now);
  const result: ActiveOrderWait[] = [];
  for (const order of orders) {
    const dishes: QueuedDish[] = [];
    for (const queue of Object.values(queueState.queues)) {
      for (const dish of queue.dishes) {
        if (order.dishIds.includes(dish.dishId)) dishes.push(dish);
      }
    }
    if (dishes.length === 0) continue;
    const queued = dishes.filter((d) => dishStatus(d) === 'queued').length;
    const cooking = dishes.length - queued;
    const readyTimes = dishes
      .map((d) => Date.parse(d.estimatedReadyAt ?? ''))
      .filter((t) => !Number.isNaN(t));
    const earliest = readyTimes.length > 0 ? Math.min(...readyTimes) : nowMs;
    const waitMinutes = Math.max(0, Math.round((earliest - nowMs) / 60000));
    result.push({
      orderId: order.orderId,
      table: order.table ?? '',
      dishCount: dishes.length,
      queuedCount: queued,
      cookingCount: cooking,
      estimatedReadyAt: new Date(earliest).toISOString(),
      waitMinutes,
      status: cooking > 0 && queued > 0 ? 'mixed' : cooking > 0 ? 'cooking' : 'queued',
    });
  }
  return result.sort((a, b) => a.waitMinutes - b.waitMinutes);
}

/**
 * Kitchen station readiness: how many dishes wait / cook per station and
 * whether the station is ready (load at or below STATION_READY_LOAD_MIN).
 */
export function stationReadiness(
  stations: StationInput[],
  queueState: CookQueueState,
): StationReadiness[] {
  return stations.map((station) => {
    const queue = queueState.queues[station.id];
    const dishes = queue ? queue.dishes : [];
    const queued = dishes.filter((d) => dishStatus(d) === 'queued').length;
    const cooking = dishes.length - queued;
    const prep = station.prepMinutes ?? 10;
    const loadMinutes = queued * prep;
    return {
      stationId: station.id,
      name: station.name,
      queued,
      cooking,
      loadMinutes,
      ready: loadMinutes <= STATION_READY_LOAD_MIN,
    };
  });
}

/** Build the full live wait time report. */
export function buildWaitTimeReport(
  orders: ActiveOrderInput[],
  queueState: CookQueueState,
  stations: StationInput[],
  tracker: AccuracyTracker = emptyTracker(),
  now: string = new Date().toISOString(),
): WaitTimeReport {
  const activeOrders = activeOrderWaits(orders, queueState, now);
  return {
    kind: 'waitTimeReport',
    generatedAt: now,
    activeOrderCount: activeOrders.length,
    activeOrders,
    stations: stationReadiness(stations, queueState),
    waitAccuracy: waitAccuracyOf(tracker),
  };
}

// ---------------------------------------------------------------------------
// Live updates over SSE
// ---------------------------------------------------------------------------

/**
 * Publish the report on the SSE channel. Every payload carries the record id
 * and an ISO "at" (board rule for live events).
 */
export function publishWaitReport(sse: SSEManager, report: WaitTimeReport): WaitTimeReport & { id: string; at: string } {
  const payload = { ...report, id: `wait-report-${Date.parse(report.generatedAt)}`, at: report.generatedAt };
  sse.publishJson(WAIT_REPORT_EVENT, payload);
  return payload;
}

/** Event name the estimator publishes; re-exported so screens subscribe to one constant. */
export const WAIT_UPDATED = WAIT_UPDATED_EVENT;
