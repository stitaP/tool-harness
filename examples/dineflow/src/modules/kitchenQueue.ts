// US0422: Cook queue and shift load tracking (epic MF042 "Kitchen allotment
// and operations").
// Plain TypeScript module in src/modules/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 23: kitchen staff: 1 head chef, 8 cooks with different station skills
//            and shifts (lunch 11:00-16:00, dinner 18:00-23:30).
//   line 41: head chef | kitchen allotment board (tablet) | ... see each cook's
//            queue and load ...
//   line 82: earliest: skill for the station, current queue, dishes already
//            cooking that can be batched, and fairness.
//   line 93: a queue simulation over every cook's queue gives each dish's start
//            and ready time; recalculated on every change.
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kitchen.ts (US0421): Cook, KitchenConfig, cooksForStation and
//     prepMinutesFor are imported; the queue is built on the owner-supplied
//     kitchen setup, never on invented cooks or prep times.
//   - src/modules/kot.ts (US0413): KotLineItem / Kot station routing concepts
//     are reused — a queued dish carries the station its KOT line routes to.
//
// Queue shape and load formula (defined here, per the card):
//   - Each cook has a CookQueue: an ordered list of QueuedDish entries.
//   - A QueuedDish is 'queued' (waiting) or 'cooking' (started) or 'done'.
//   - LOAD FORMULA (weighted value, in minutes of remaining work):
//       load(cook) = sum(prepMinutes of queued dishes)
//                  + COOKING_LOAD_WEIGHT * sum(prepMinutes of cooking dishes)
//     with COOKING_LOAD_WEIGHT = 0: a started dish is already on the fire, so
//     it adds no REMAINING load — but it is never reassigned and never
//     double-counted (it is counted once, as cooking, in `cooking` count and
//     in `cookingMinutes`, and excluded from the remaining-load sum).
//   - Earliest feasible finish time for a dish on a cook:
//       finish(cook, dish) = now + load(cook) + prepMinutes(dish)
//     Allotment picks the skilled cook with the smallest finish time (spec
//     line 82: skill for the station, current queue, fairness).

import type { Cook, KitchenConfig } from './kitchen.ts';
import { cooksForStation, prepMinutesFor } from './kitchen.ts';

// ---------------------------------------------------------------------------
// Queue state shape.
// ---------------------------------------------------------------------------

export type QueuedDishStatus = 'queued' | 'cooking' | 'done';

export function isQueuedDishStatus(value: unknown): value is QueuedDishStatus {
  return value === 'queued' || value === 'cooking' || value === 'done';
}

/** One dish sitting in a cook's queue (a KOT line being cooked). */
export interface QueuedDish {
  /** Unique dish id, e.g. "KOT-00001:L1". */
  dishId: string;
  /** KOT the dish belongs to (KotLineItem source, US0413). */
  kotId: string;
  itemId: string;
  name: string;
  quantity: number;
  /** Station this dish routes to (KOT line station). */
  stationId: string;
  /** Prep time in minutes (prepMinutesFor, US0421); required to compute load. */
  prepMinutes: number;
  status: QueuedDishStatus;
  /** Cook currently assigned; started dishes keep their cook. */
  cookId: string;
  enqueuedAt: string;
  startedAt?: string;
  doneAt?: string;
}

/** One cook's live queue. */
export interface CookQueue {
  cookId: string;
  /** Dishes in queue order (oldest first); done dishes are kept for the shift. */
  dishes: QueuedDish[];
}

/** Shared queue state: every cook's queue, keyed by cook id. */
export interface CookQueueState {
  schemaVersion: number;
  kind: string;
  /** ISO time of the last recalculation (spec line 93). */
  updatedAt: string;
  queues: Record<string, CookQueue>;
}

export const COOK_QUEUE_STATE_KIND = 'cook-queues';
export const COOK_QUEUE_SCHEMA_VERSION = 1;

/**
 * Weight of a started (cooking) dish in the remaining-load formula.
 * 0 = a started dish adds no remaining load but is still counted once as
 * active cooking (never reassigned, never double-counted).
 */
export const COOKING_LOAD_WEIGHT = 0;

// ---------------------------------------------------------------------------
// State construction.
// ---------------------------------------------------------------------------

/** Empty shared queue state with one empty queue per cook. */
export function createCookQueueState(cooks: Cook[], now: string = new Date().toISOString()): CookQueueState {
  const queues: Record<string, CookQueue> = {};
  for (const cook of cooks) queues[cook.id] = { cookId: cook.id, dishes: [] };
  return {
    schemaVersion: COOK_QUEUE_SCHEMA_VERSION,
    kind: COOK_QUEUE_STATE_KIND,
    updatedAt: now,
    queues,
  };
}

/** Queue of one cook; undefined when the cook is not in the state. */
export function queueForCook(state: CookQueueState, cookId: string): CookQueue | undefined {
  return state.queues[cookId];
}

// ---------------------------------------------------------------------------
// Queue mutation: add / remove / start dishes.
// ---------------------------------------------------------------------------

/**
 * Add a dish to a cook's queue (status 'queued'). Returns the new state.
 * Throws when the cook has no queue in the state.
 */
export function addDishToQueue(
  state: CookQueueState,
  cookId: string,
  dish: Omit<QueuedDish, 'status' | 'cookId' | 'enqueuedAt'> & { enqueuedAt?: string },
  now: string = new Date().toISOString(),
): CookQueueState {
  const queue = state.queues[cookId];
  if (!queue) throw new Error(`no queue for cook "${cookId}"`);
  // A dish id is unique across the whole state: it cannot sit in two queues.
  for (const other of Object.values(state.queues)) {
    if (other.dishes.some((d) => d.dishId === dish.dishId)) {
      throw new Error(`dish "${dish.dishId}" is already in cook "${other.cookId}"'s queue`);
    }
  }
  const entry: QueuedDish = {
    ...dish,
    status: 'queued',
    cookId,
    enqueuedAt: dish.enqueuedAt ?? now,
  };
  queue.dishes.push(entry);
  state.updatedAt = now;
  return state;
}

/**
 * Remove a dish from a cook's queue entirely (e.g. cancelled). A started
 * (cooking) dish CANNOT be removed — it is already on the fire; use
 * markDishDone instead. Returns the new state.
 */
export function removeDishFromQueue(
  state: CookQueueState,
  cookId: string,
  dishId: string,
  now: string = new Date().toISOString(),
): CookQueueState {
  const queue = state.queues[cookId];
  if (!queue) throw new Error(`no queue for cook "${cookId}"`);
  const dish = queue.dishes.find((d) => d.dishId === dishId);
  if (!dish) throw new Error(`dish "${dishId}" is not in cook "${cookId}"'s queue`);
  if (dish.status === 'cooking') {
    throw new Error(`dish "${dishId}" is already cooking and cannot be removed from the queue`);
  }
  queue.dishes = queue.dishes.filter((d) => d.dishId !== dishId);
  state.updatedAt = now;
  return state;
}

/**
 * Mark a queued dish as started (cooking). The dish stays on the same cook —
 * started dishes are never reassigned. Returns the new state.
 */
export function startDish(
  state: CookQueueState,
  cookId: string,
  dishId: string,
  now: string = new Date().toISOString(),
): CookQueueState {
  const queue = state.queues[cookId];
  if (!queue) throw new Error(`no queue for cook "${cookId}"`);
  const dish = queue.dishes.find((d) => d.dishId === dishId);
  if (!dish) throw new Error(`dish "${dishId}" is not in cook "${cookId}"'s queue`);
  if (dish.status !== 'queued') throw new Error(`dish "${dishId}" is not queued (status "${dish.status}")`);
  dish.status = 'cooking';
  dish.startedAt = now;
  state.updatedAt = now;
  return state;
}

/** Mark a cooking dish as done. Returns the new state. */
export function markDishDone(
  state: CookQueueState,
  cookId: string,
  dishId: string,
  now: string = new Date().toISOString(),
): CookQueueState {
  const queue = state.queues[cookId];
  if (!queue) throw new Error(`no queue for cook "${cookId}"`);
  const dish = queue.dishes.find((d) => d.dishId === dishId);
  if (!dish) throw new Error(`dish "${dishId}" is not in cook "${cookId}"'s queue`);
  if (dish.status !== 'cooking') throw new Error(`dish "${dishId}" is not cooking (status "${dish.status}")`);
  dish.status = 'done';
  dish.doneAt = now;
  state.updatedAt = now;
  return state;
}

// ---------------------------------------------------------------------------
// Load calculation.
// ---------------------------------------------------------------------------

/** Load summary for one cook's queue. */
export interface CookLoad {
  cookId: string;
  /** Remaining load in minutes (the weighted formula above). */
  loadMinutes: number;
  /** Sum of prep minutes of queued (not yet started) dishes. */
  queuedMinutes: number;
  /** Sum of prep minutes of cooking (started) dishes — counted once, at weight 0. */
  cookingMinutes: number;
  queuedCount: number;
  cookingCount: number;
  doneCount: number;
}

/**
 * Calculate one cook's queue load from assigned dishes and active cooking
 * state. Started dishes contribute COOKING_LOAD_WEIGHT (0) to the remaining
 * load: they are counted exactly once, as cooking, and never double-counted
 * as queued.
 */
export function cookLoad(state: CookQueueState, cookId: string): CookLoad {
  const queue = state.queues[cookId];
  if (!queue) throw new Error(`no queue for cook "${cookId}"`);
  let queuedMinutes = 0;
  let cookingMinutes = 0;
  let queuedCount = 0;
  let cookingCount = 0;
  let doneCount = 0;
  for (const dish of queue.dishes) {
    if (dish.status === 'queued') {
      queuedMinutes += dish.prepMinutes;
      queuedCount += 1;
    } else if (dish.status === 'cooking') {
      cookingMinutes += dish.prepMinutes;
      cookingCount += 1;
    } else {
      doneCount += 1;
    }
  }
  return {
    cookId,
    loadMinutes: queuedMinutes + COOKING_LOAD_WEIGHT * cookingMinutes,
    queuedMinutes,
    cookingMinutes,
    queuedCount,
    cookingCount,
    doneCount,
  };
}

/** Load of every cook in the state (the head chef's load board). */
export function allCookLoads(state: CookQueueState): CookLoad[] {
  return Object.keys(state.queues).map((cookId) => cookLoad(state, cookId));
}

// ---------------------------------------------------------------------------
// Allotment: earliest feasible finish time (spec line 82).
// ---------------------------------------------------------------------------

/**
 * Earliest feasible finish time (epoch ms) for a dish on a cook:
 * now + current remaining load + the dish's prep minutes. Dishes already
 * cooking are part of the load calculation but never move the dish.
 */
export function earliestFinishMs(
  state: CookQueueState,
  cookId: string,
  prepMinutes: number,
  nowMs: number = Date.now(),
): number {
  return nowMs + cookLoad(state, cookId).loadMinutes * 60_000 + prepMinutes * 60_000;
}

/**
 * Allot a dish to the skilled cook with the earliest feasible finish time.
 * Candidates are the cooks skilled at the dish's station (spec line 82);
 * ties break on the smaller current load, then on cook id (fairness).
 * Returns the chosen cook id, or undefined when no cook is skilled there.
 */
export function allotDish(
  state: CookQueueState,
  config: KitchenConfig,
  dish: Omit<QueuedDish, 'status' | 'cookId' | 'enqueuedAt' | 'prepMinutes'>,
  now: string = new Date().toISOString(),
  nowMs: number = Date.now(),
): string | undefined {
  const candidates = cooksForStation(config, dish.stationId).filter((c) => state.queues[c.id]);
  if (candidates.length === 0) return undefined;
  const prep = prepMinutesFor(config, dish.stationId, dish.itemId);
  if (prep === undefined) return undefined;
  let best: Cook | undefined;
  let bestFinish = Infinity;
  let bestLoad = Infinity;
  for (const cook of candidates) {
    const finish = earliestFinishMs(state, cook.id, prep, nowMs);
    const load = cookLoad(state, cook.id).loadMinutes;
    if (
      finish < bestFinish ||
      (finish === bestFinish && load < bestLoad) ||
      (finish === bestFinish && load === bestLoad && best !== undefined && cook.id < best.id)
    ) {
      best = cook;
      bestFinish = finish;
      bestLoad = load;
    }
  }
  if (!best) return undefined;
  addDishToQueue(state, best.id, { ...dish, prepMinutes: prep }, now);
  return best.id;
}

// ---------------------------------------------------------------------------
// Head chef queue view (spec line 41: see each cook's queue and load).
// ---------------------------------------------------------------------------

/** One row of the head chef's allotment board, derived from the shared state. */
export interface CookQueueViewRow {
  cookId: string;
  cookName: string;
  role: string;
  load: CookLoad;
  queue: QueuedDish[];
}

/**
 * Derive the head chef's queue view from the shared state: every cook with
 * their queue (in order) and their load. Pure function of the state — the
 * board is recalculated on every change (spec line 93).
 */
export function deriveQueueView(state: CookQueueState, config: KitchenConfig): CookQueueViewRow[] {
  return Object.values(state.queues).map((queue) => {
    const cook = config.cooks.find((c) => c.id === queue.cookId);
    return {
      cookId: queue.cookId,
      cookName: cook?.name ?? queue.cookId,
      role: cook?.role ?? 'cook',
      load: cookLoad(state, queue.cookId),
      queue: [...queue.dishes],
    };
  });
}
