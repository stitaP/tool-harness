// US0434: Live wait-time estimator — learned prep times, cook queues, ranges,
// live updates (epic MF043 "Menu, recipes, stock, and live operations").
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 91: prep time per item per cook, learned from recorded start/done
//            times (median and spread of the last 30; the standard time until
//            there is data).
//   line 93: recalculated on every queue change and published over SSE.
//   line 95: the customer sees a range ("ready in 12-16 min"), never a single
//            exact minute; a delivery order adds the route time.
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kitchenQueue.ts (US0426): queueForCook, earliestFinishMs,
//     allCookLoads — the cook queues this estimator reads.
//   - src/modules/kitchenWorkflow.ts (US0425): standardPrepMinutes — the menu's
//     standard prep time used until there is learned data.
//   - src/modules/events.ts (US0403): SSEManager.publishJson — the live channel.
//   - src/lib/jsonStore.ts (US0401): atomic JSONL append for prep-times.jsonl.
//   - oat-and-ember-bakes routes.ts (owner's earlier project): route minutes
//     are added to the ready range for delivery orders (deliveryEta).
//
// Decided (goldfish review 2026-11-27):
//   - A range is { minMin, maxMin }: min = median of the last 30 prep times
//     (or standardPrepMinutes when fewer than 5 records), max = min + spread
//     (p80 - median, at least 2 minutes); both rounded up to whole minutes.
//   - Event "wait.updated" with
//     { orderId, dishes: [{ lineId, minMin, maxMin }], orderMin, orderMax, at }.
//   - data/prep-times.jsonl is written only by this module, append-only,
//     write-to-temp-then-rename, under a per-file in-process lock.

import * as fs from 'fs';
import * as path from 'path';
import { filePathFor, getDataDir } from '../lib/jsonStore.ts';
import {
  allCookLoads,
  earliestFinishMs,
  queueForCook,
  type CookQueueState,
  type QueuedDish,
} from './kitchenQueue.ts';
import {
  standardPrepMinutes,
  type KitchenWorkflowState,
} from './kitchenWorkflow.ts';
import type { SSEManager } from './events.ts';
import { routeMinutes, type LatLng } from './routes.ts';

// ---------------------------------------------------------------------------
// Types.
// ---------------------------------------------------------------------------

/** A wait range in whole minutes, e.g. { minMin: 12, maxMin: 16 }. */
export interface WaitRange {
  minMin: number;
  maxMin: number;
}

/** One recorded start/done pair for a dish cooked by a cook (JSONL line). */
export interface PrepTimeRecord {
  kind: 'prep-time';
  itemId: string;
  cookId: string;
  dishId?: string;
  startedAt: string;
  doneAt: string;
  /** Actual prep duration in minutes (doneAt - startedAt). */
  minutes: number;
  at: string;
}

/** Payload of the "wait.updated" SSE event. */
export interface WaitUpdatedPayload {
  orderId: string;
  dishes: Array<{ lineId: string; minMin: number; maxMin: number }>;
  orderMin: number;
  orderMax: number;
  at: string;
}

export const WAIT_UPDATED_EVENT = 'wait.updated';
export const PREP_TIMES_FILE = 'prep-times.jsonl';

/** How many of the most recent records per (item, cook) are learned from. */
export const LEARN_WINDOW = 30;
/** Below this many records the menu's standard prep time is used instead. */
export const MIN_RECORDS_FOR_LEARNING = 5;
/** The spread never goes below this many minutes. */
export const MIN_SPREAD_MIN = 2;

// ---------------------------------------------------------------------------
// Learned prep times (data/prep-times.jsonl).
// ---------------------------------------------------------------------------

// Per-file in-process lock (a promise chain) so two apps cannot lose an update.
let prepTimesLock: Promise<unknown> = Promise.resolve();

function withPrepTimesLock<T>(fn: () => T): Promise<T> {
  const run = prepTimesLock.then(fn, fn);
  prepTimesLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function readRecords(dataDir: string): PrepTimeRecord[] {
  const full = filePathFor(dataDir, PREP_TIMES_FILE);
  let raw: string;
  try {
    raw = fs.readFileSync(full, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const records: PrepTimeRecord[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as PrepTimeRecord;
      if (parsed && parsed.kind === 'prep-time') records.push(parsed);
    } catch {
      // Skip malformed lines; never crash the estimator on bad data.
    }
  }
  return records;
}

/** Append one start/done record to data/prep-times.jsonl (atomic, locked). */
export function recordPrepTime(
  record: Omit<PrepTimeRecord, 'kind' | 'minutes' | 'at'> & { minutes?: number; at?: string },
  dataDir: string = getDataDir(),
): Promise<PrepTimeRecord> {
  return withPrepTimesLock(() => {
    const started = Date.parse(record.startedAt);
    const done = Date.parse(record.doneAt);
    const minutes =
      record.minutes ??
      (Number.isFinite(started) && Number.isFinite(done)
        ? Math.max(0, (done - started) / 60_000)
        : 0);
    const full: PrepTimeRecord = {
      kind: 'prep-time',
      itemId: record.itemId,
      cookId: record.cookId,
      dishId: record.dishId,
      startedAt: record.startedAt,
      doneAt: record.doneAt,
      minutes,
      at: record.at ?? new Date().toISOString(),
    };
    const file = filePathFor(dataDir, PREP_TIMES_FILE);
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
    const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    fs.writeFileSync(tmp, existing ? existing.replace(/\s*$/, '') + '\n' : '');
    fs.appendFileSync(tmp, JSON.stringify(full) + '\n');
    fs.renameSync(tmp, file);
    return full;
  });
}

// ---------------------------------------------------------------------------
// Statistics.
// ---------------------------------------------------------------------------

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function median(sorted: number[]): number {
  return percentile(sorted, 50);
}

// ---------------------------------------------------------------------------
// The estimator.
// ---------------------------------------------------------------------------

export interface WaitTimeEstimator {
  /** Learned prep-time range for one item cooked by one cook, in minutes. */
  prepTime(itemId: string, cookId: string, fallbackMinutes?: number): WaitRange;
  /** Ready-time range for one queued dish, relative to now, in minutes. */
  dishReady(dish: QueuedDish, nowMs?: number): WaitRange;
  /** Ready-time range for a whole order (all dishes ready), in minutes. */
  orderReady(orderId: string, dishes: QueuedDish[], nowMs?: number): WaitRange;
  /** Delivery ETA: the order's ready range shifted by the route time. */
  deliveryEta(orderId: string, dishes: QueuedDish[], routeMinutes: number, nowMs?: number): WaitRange;
  /** Recalculate one order and publish "wait.updated" over SSE. */
  publishWaitUpdated(sse: SSEManager, orderId: string, dishes: QueuedDish[], nowMs?: number): WaitUpdatedPayload;
  /** Recalculate every order in the queue state and publish wait.updated for each. */
  recalculateAll(sse: SSEManager, queueState: CookQueueState, nowMs?: number): WaitUpdatedPayload[];
}

export function createWaitTimeEstimator(
  queueState: CookQueueState,
  workflow?: KitchenWorkflowState,
  dataDir: string = getDataDir(),
): WaitTimeEstimator {
  function standardMinutes(dish: QueuedDish): number {
    if (workflow) return standardPrepMinutes(workflow, dish);
    return dish.prepMinutes;
  }

  function prepTime(itemId: string, cookId: string, fallbackMinutes = 10): WaitRange {
    const records = readRecords(dataDir).filter(
      (r) => r.itemId === itemId && r.cookId === cookId,
    );
    // Only the last LEARN_WINDOW records count.
    const window = records.slice(-LEARN_WINDOW).map((r) => r.minutes).sort((a, b) => a - b);
    if (window.length < MIN_RECORDS_FOR_LEARNING) {
      const min = Math.ceil(fallbackMinutes);
      return { minMin: min, maxMin: min + MIN_SPREAD_MIN };
    }
    const med = median(window);
    const p80 = percentile(window, 80);
    const spread = Math.max(MIN_SPREAD_MIN, p80 - med);
    return { minMin: Math.ceil(med), maxMin: Math.ceil(med + spread) };
  }

  function dishReady(dish: QueuedDish, nowMs: number = Date.now()): WaitRange {
    const learned = prepTime(dish.itemId, dish.cookId, standardMinutes(dish));
    // Ready time comes from the cook's queue: everything ahead of this dish
    // plus this dish's own prep time (earliestFinishMs, kitchenQueue.ts).
    const finishMs = earliestFinishMs(queueState, dish.cookId, learned.minMin, nowMs);
    const finishMaxMs = earliestFinishMs(queueState, dish.cookId, learned.maxMin, nowMs);
    const minMin = Math.max(0, Math.ceil((finishMs - nowMs) / 60_000));
    const maxMin = Math.max(minMin, Math.ceil((finishMaxMs - nowMs) / 60_000));
    return { minMin, maxMin };
  }

  function orderReady(orderId: string, dishes: QueuedDish[], nowMs: number = Date.now()): WaitRange {
    if (dishes.length === 0) return { minMin: 0, maxMin: 0 };
    let minMin = 0;
    let maxMin = 0;
    for (const dish of dishes) {
      const r = dishReady(dish, nowMs);
      minMin = Math.max(minMin, r.minMin);
      maxMin = Math.max(maxMin, r.maxMin);
    }
    return { minMin, maxMin };
  }

  function deliveryEta(
    orderId: string,
    dishes: QueuedDish[],
    routeMinutes: number,
    nowMs: number = Date.now(),
  ): WaitRange {
    const ready = orderReady(orderId, dishes, nowMs);
    // Route time from the route planner (oat-and-ember-bakes routes.ts) shifts
    // the whole range by the delivery leg.
    return { minMin: ready.minMin + routeMinutes, maxMin: ready.maxMin + routeMinutes };
  }

  function publishWaitUpdated(
    sse: SSEManager,
    orderId: string,
    dishes: QueuedDish[],
    nowMs: number = Date.now(),
  ): WaitUpdatedPayload {
    const perDish = dishes.map((d) => {
      const r = dishReady(d, nowMs);
      return { lineId: d.dishId, minMin: r.minMin, maxMin: r.maxMin };
    });
    const order = orderReady(orderId, dishes, nowMs);
    const payload: WaitUpdatedPayload = {
      orderId,
      dishes: perDish,
      orderMin: order.minMin,
      orderMax: order.maxMin,
      at: new Date(nowMs).toISOString(),
    };
    sse.publishJson(WAIT_UPDATED_EVENT, payload);
    return payload;
  }

  function recalculateAll(
    sse: SSEManager,
    state: CookQueueState,
    nowMs: number = Date.now(),
  ): WaitUpdatedPayload[] {
    // Group every queued (not done) dish by KOT and publish one event per order.
    const byOrder = new Map<string, QueuedDish[]>();
    for (const load of allCookLoads(state)) {
      const queue = queueForCook(state, load.cookId);
      if (!queue) continue;
      for (const dish of queue.dishes) {
        if (dish.status === 'done') continue;
        const list = byOrder.get(dish.kotId) ?? [];
        list.push(dish);
        byOrder.set(dish.kotId, list);
      }
    }
    const payloads: WaitUpdatedPayload[] = [];
    for (const [orderId, dishes] of byOrder) {
      payloads.push(publishWaitUpdated(sse, orderId, dishes, nowMs));
    }
    return payloads;
  }

  return { prepTime, dishReady, orderReady, deliveryEta, publishWaitUpdated, recalculateAll };
}

// Re-exported for screens and tests that need the queue helpers this module reads.
export { queueForCook, allCookLoads, earliestFinishMs };
export type { CookQueueState, QueuedDish };
