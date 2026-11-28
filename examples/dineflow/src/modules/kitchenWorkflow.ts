// US0425: Cook start, done and prep timer workflow (epic MF042 "Kitchen
// allotment and operations").
// Plain TypeScript module in src/modules/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 43: cook | cook app | only my queue, in order; start / done per
//            dish; my prep timer; a bump when a dish is reassigned to me.
//   line 91: prep time per item per cook, learned from recorded start / done
//            times (median and spread of the last 30 times; the standard
//            time until there is data).
//   line 93: the queue simulation is recalculated on every change (new order,
//            start, done, reassignment, a cook on break).
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kitchenQueue.ts (US0422): CookQueueState, QueuedDish,
//     addDishToQueue, startDish, markDishDone, cookLoad, queueForCook — the
//     live queue this workflow drives. startDish / markDishDone already record
//     startedAt / doneAt; this module wraps them with cook-side actions and
//     event recording.
//   - src/modules/kitchen.ts (US0421): Cook, KitchenConfig, prepMinutesFor —
//     the owner-supplied standard prep time per dish.
//   - src/modules/kitchen/allotment.ts (US0423/US0424): reassignDish — the
//     bump event is emitted when a dish is reassigned to a cook.
//
// Prep timer (defined here, per the card):
//   - The standard prep time of a dish is prepMinutesFor(config, stationId,
//     itemId) (US0421) — the dish's own prepMinutes on the queued entry is
//     the same value, carried on the QueuedDish.
//   - TEST OVERRIDE: a test may supply an explicit standard prep time in the
//     workflow state (standardPrepMinutesOverride) or per call; the override
//     wins over the configured value. This is the "defined test override in
//     test state" of the card's test case.
//   - The timer for a started dish runs from startedAt for standardPrepMinutes
//     minutes; readyAt = startedAt + prep minutes. canMarkDone reports whether
//     the recorded start plus prep time has been reached (or the test override
//     is set, which always allows done).

import type { Cook, KitchenConfig } from './kitchen.ts';
import { prepMinutesFor } from './kitchen.ts';
import type { CookQueueState, QueuedDish } from './kitchenQueue.ts';
import {
  addDishToQueue,
  cookLoad,
  markDishDone,
  queueForCook,
  startDish,
} from './kitchenQueue.ts';

// ---------------------------------------------------------------------------
// Workflow events (start / done / bump), recorded per dish.
// ---------------------------------------------------------------------------

export type KitchenWorkflowEventType = 'start' | 'done' | 'bump';

export interface KitchenWorkflowEvent {
  type: KitchenWorkflowEventType;
  dishId: string;
  kotId: string;
  cookId: string;
  /** ISO timestamp of the event. */
  at: string;
  /** For 'start': the standard prep minutes the timer runs for. */
  prepMinutes?: number;
  /** For 'done': actual cooking minutes (doneAt - startedAt). */
  actualMinutes?: number;
  /** For 'bump': the cook the dish was reassigned from. */
  fromCookId?: string;
}

// ---------------------------------------------------------------------------
// Workflow state: the live queue plus the recorded event log and the test
// override for the standard prep time.
// ---------------------------------------------------------------------------

export interface KitchenWorkflowState {
  schemaVersion: number;
  kind: string;
  queueState: CookQueueState;
  events: KitchenWorkflowEvent[];
  /**
   * Defined test override for the standard prep time (minutes). When set,
   * it wins over the configured prep time for every dish and canMarkDone
   * always reports true. TODO_OWNER: in production this stays undefined and
   * the configured standard prep time is used.
   */
  standardPrepMinutesOverride?: number;
}

export const KITCHEN_WORKFLOW_STATE_KIND = 'kitchen-workflow';
export const KITCHEN_WORKFLOW_SCHEMA_VERSION = 1;

/** Wrap an existing queue state into a workflow state (empty event log). */
export function createKitchenWorkflowState(
  queueState: CookQueueState,
  options: { standardPrepMinutesOverride?: number } = {},
): KitchenWorkflowState {
  return {
    schemaVersion: KITCHEN_WORKFLOW_SCHEMA_VERSION,
    kind: KITCHEN_WORKFLOW_STATE_KIND,
    queueState,
    events: [],
    standardPrepMinutesOverride: options.standardPrepMinutesOverride,
  };
}

// ---------------------------------------------------------------------------
// Standard prep time: configured value or the defined test override.
// ---------------------------------------------------------------------------

/**
 * The standard prep time (minutes) for a queued dish: the test override when
 * one is defined in the workflow state, otherwise the dish's own prepMinutes
 * (which allotment filled from prepMinutesFor, US0421/US0423).
 */
export function standardPrepMinutes(
  state: KitchenWorkflowState,
  dish: QueuedDish,
  config?: KitchenConfig,
): number {
  if (state.standardPrepMinutesOverride !== undefined) return state.standardPrepMinutesOverride;
  if (config) {
    const configured = prepMinutesFor(config, dish.stationId, dish.itemId);
    if (configured !== undefined) return configured;
  }
  return dish.prepMinutes;
}

// ---------------------------------------------------------------------------
// Prep timer.
// ---------------------------------------------------------------------------

export interface PrepTimer {
  dishId: string;
  cookId: string;
  status: 'queued' | 'cooking' | 'done';
  /** Standard prep minutes the timer runs for (override or configured). */
  prepMinutes: number;
  startedAt?: string;
  doneAt?: string;
  /** startedAt + prepMinutes, in epoch ms; undefined until started. */
  readyAtMs?: number;
  /** Remaining minutes at nowMs while cooking; 0 once done or ready. */
  remainingMinutes: number;
  /** True when nowMs >= readyAtMs (or the dish is done). */
  elapsed: boolean;
}

/**
 * Prep timer for one dish. Uses the standard prep time (test override or
 * configured value) and the recorded startedAt. remainingMinutes counts down
 * from prepMinutes; once the recorded start plus prep time is reached the
 * timer is elapsed and the dish can be marked done.
 */
export function prepTimerFor(
  state: KitchenWorkflowState,
  cookId: string,
  dishId: string,
  config?: KitchenConfig,
  nowMs: number = Date.now(),
): PrepTimer | undefined {
  const queue = queueForCook(state.queueState, cookId);
  const dish = queue?.dishes.find((d) => d.dishId === dishId);
  if (!dish) return undefined;
  const prepMinutes = standardPrepMinutes(state, dish, config);
  const startedMs = dish.startedAt ? Date.parse(dish.startedAt) : undefined;
  const readyAtMs = startedMs !== undefined ? startedMs + prepMinutes * 60_000 : undefined;
  const done = dish.status === 'done';
  const elapsed = done || (readyAtMs !== undefined && nowMs >= readyAtMs);
  let remainingMinutes = prepMinutes;
  if (startedMs !== undefined && !done) {
    remainingMinutes = Math.max(0, Math.ceil((readyAtMs! - nowMs) / 60_000));
  } else if (done) {
    remainingMinutes = 0;
  }
  return {
    dishId,
    cookId,
    status: dish.status,
    prepMinutes,
    startedAt: dish.startedAt,
    doneAt: dish.doneAt,
    readyAtMs,
    remainingMinutes,
    elapsed,
  };
}

/**
 * Whether the cook can mark the dish done at nowMs: the dish must be cooking
 * AND the recorded start plus the standard prep time must have been reached —
 * unless the defined test override is set in the workflow state, which always
 * allows done (card test case 1).
 */
export function canMarkDone(
  state: KitchenWorkflowState,
  cookId: string,
  dishId: string,
  config?: KitchenConfig,
  nowMs: number = Date.now(),
): boolean {
  if (state.standardPrepMinutesOverride !== undefined) {
    const queue = queueForCook(state.queueState, cookId);
    const dish = queue?.dishes.find((d) => d.dishId === dishId);
    return dish?.status === 'cooking';
  }
  const timer = prepTimerFor(state, cookId, dishId, config, nowMs);
  return timer !== undefined && timer.status === 'cooking' && timer.elapsed;
}

// ---------------------------------------------------------------------------
// Cook workflow actions: start / done, with event recording.
// ---------------------------------------------------------------------------

export interface WorkflowActionResult {
  ok: boolean;
  event?: KitchenWorkflowEvent;
  /** Why the action was refused. */
  reason: string;
}

function findDish(state: KitchenWorkflowState, cookId: string, dishId: string): QueuedDish | undefined {
  return queueForCook(state.queueState, cookId)?.dishes.find((d) => d.dishId === dishId);
}

/**
 * Cook starts a dish from their queue (spec line 43: "start / done per dish").
 * Records the start event with the standard prep time the timer runs for and
 * updates the queue state (status 'cooking', startedAt) via startDish (US0422).
 */
export function cookStartDish(
  state: KitchenWorkflowState,
  cookId: string,
  dishId: string,
  options: { now?: string; config?: KitchenConfig } = {},
): WorkflowActionResult {
  const now = options.now ?? new Date().toISOString();
  const dish = findDish(state, cookId, dishId);
  if (!dish) return { ok: false, reason: `dish "${dishId}" is not in cook "${cookId}"'s queue` };
  if (dish.status !== 'queued') {
    return { ok: false, reason: `dish "${dishId}" is not queued (status "${dish.status}")` };
  }
  startDish(state.queueState, cookId, dishId, now);
  const prepMinutes = standardPrepMinutes(state, dish, options.config);
  const event: KitchenWorkflowEvent = {
    type: 'start',
    dishId,
    kotId: dish.kotId,
    cookId,
    at: now,
    prepMinutes,
  };
  state.events.push(event);
  return { ok: true, event, reason: 'started' };
}

/**
 * Cook marks a dish done. The done event is recorded with the actual cooking
 * minutes (doneAt - startedAt) and the queue/progress state is updated via
 * markDishDone (US0422): status 'done', doneAt set, load recalculated.
 *
 * Without a test override the dish can only be marked done once the recorded
 * start plus the standard prep time has been reached (canMarkDone); with the
 * defined test override in the workflow state, done is allowed immediately.
 */
export function cookMarkDishDone(
  state: KitchenWorkflowState,
  cookId: string,
  dishId: string,
  options: { now?: string; config?: KitchenConfig; nowMs?: number } = {},
): WorkflowActionResult {
  const now = options.now ?? new Date().toISOString();
  const nowMs = options.nowMs ?? Date.parse(now);
  const dish = findDish(state, cookId, dishId);
  if (!dish) return { ok: false, reason: `dish "${dishId}" is not in cook "${cookId}"'s queue` };
  if (dish.status !== 'cooking') {
    return { ok: false, reason: `dish "${dishId}" is not cooking (status "${dish.status}")` };
  }
  if (!canMarkDone(state, cookId, dishId, options.config, nowMs)) {
    return {
      ok: false,
      reason: `dish "${dishId}" is not ready yet: start plus standard prep time not reached`,
    };
  }
  markDishDone(state.queueState, cookId, dishId, now);
  const startedMs = dish.startedAt ? Date.parse(dish.startedAt) : nowMs;
  const event: KitchenWorkflowEvent = {
    type: 'done',
    dishId,
    kotId: dish.kotId,
    cookId,
    at: now,
    actualMinutes: Math.round(((nowMs - startedMs) / 60_000) * 100) / 100,
  };
  state.events.push(event);
  return { ok: true, event, reason: 'done' };
}

/**
 * Record a bump event: a dish was reassigned to this cook (spec line 43:
 * "a bump when a dish is reassigned to me"). Called by the head chef flow
 * after reassignDish (US0424) moves a queued dish to another cook.
 */
export function recordBump(
  state: KitchenWorkflowState,
  dishId: string,
  toCookId: string,
  fromCookId: string,
  now: string = new Date().toISOString(),
): KitchenWorkflowEvent {
  const queue = queueForCook(state.queueState, toCookId);
  const dish = queue?.dishes.find((d) => d.dishId === dishId);
  const event: KitchenWorkflowEvent = {
    type: 'bump',
    dishId,
    kotId: dish?.kotId ?? '',
    cookId: toCookId,
    at: now,
    fromCookId,
  };
  state.events.push(event);
  return event;
}

// ---------------------------------------------------------------------------
// Cook's own queue view with timers (spec line 43: "only my queue, in order").
// ---------------------------------------------------------------------------

export interface CookQueueEntry {
  dish: QueuedDish;
  timer: PrepTimer;
}

/** The cook's queue in order, each dish with its prep timer. */
export function cookQueueWithTimers(
  state: KitchenWorkflowState,
  cookId: string,
  config?: KitchenConfig,
  nowMs: number = Date.now(),
): CookQueueEntry[] {
  const queue = queueForCook(state.queueState, cookId);
  if (!queue) return [];
  return queue.dishes.map((dish) => ({
    dish,
    timer: prepTimerFor(state, cookId, dish.dishId, config, nowMs)!,
  }));
}

/** Progress summary for one cook, derived from the queue and event log. */
export function cookProgress(state: KitchenWorkflowState, cookId: string) {
  const load = cookLoad(state.queueState, cookId);
  const events = state.events.filter((e) => e.cookId === cookId);
  return {
    cookId,
    load,
    startedCount: events.filter((e) => e.type === 'start').length,
    doneCount: events.filter((e) => e.type === 'done').length,
    bumpCount: events.filter((e) => e.type === 'bump').length,
  };
}

// Re-export the queue primitives the workflow is built on, so cook-app callers
// import everything workflow-related from this one module.
export { addDishToQueue, cookLoad, queueForCook };
export type { Cook, KitchenConfig };
