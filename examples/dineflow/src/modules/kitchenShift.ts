// US0426: break and shift-end queue handover (epic MF042 "Kitchen allotment
// and operations").
//
// Spec line 85: "When a cook goes on break or the shift ends, the queue is
// moved to the others. Every start and done is recorded."
// Spec line 83: "the app never moves a dish a cook has started."
//
// Rules implemented here:
//   - A cook can be marked on break or off shift (shift end). Availability is
//     tracked in a CookShiftState next to the live CookQueueState (US0422).
//   - On break or shift end, every UNSTARTED ('queued') dish in that cook's
//     queue is handed over to an eligible remaining cook: skilled for the
//     dish's station, working the shift, and currently available (not on
//     break, not off shift). Selection reuses the US0423 rules — batching
//     first (canBatch), then earliest feasible finish (cookLoad + prep),
//     ties broken by fairness (fewer queued dishes, then cook id).
//   - Started ('cooking') and 'done' dishes are NEVER moved; they stay on the
//     cook who started them.
//   - Fallback: when no eligible available cook exists for a dish, the dish
//     stays in the departing cook's queue and is reported as unassigned —
//     it is never dropped and never duplicated.
//
// Run the tests: node --test tests/kitchenShift.test.ts

import type { Cook, KitchenConfig } from './kitchen.ts';
import {
  addDishToQueue,
  cookLoad,
  removeDishFromQueue,
  type CookQueueState,
  type QueuedDish,
} from './kitchenQueue.ts';
import { canBatch, eligibleCooks } from './kitchen/allotment.ts';

// ---------------------------------------------------------------------------
// Cook availability (break / shift end).
// ---------------------------------------------------------------------------

export type CookAvailability = 'working' | 'break' | 'off_shift';

export function isCookAvailability(value: unknown): value is CookAvailability {
  return value === 'working' || value === 'break' || value === 'off_shift';
}

/** Availability of every cook, keyed by cook id. */
export interface CookShiftState {
  schemaVersion: number;
  kind: string;
  /** ISO time of the last availability change. */
  updatedAt: string;
  cooks: Record<string, CookAvailability>;
}

export const COOK_SHIFT_STATE_KIND = 'cook-shifts';
export const COOK_SHIFT_SCHEMA_VERSION = 1;

/** Every cook starts the shift working. */
export function createCookShiftState(cooks: Cook[], now: string = new Date().toISOString()): CookShiftState {
  const availability: Record<string, CookAvailability> = {};
  for (const cook of cooks) availability[cook.id] = 'working';
  return {
    schemaVersion: COOK_SHIFT_SCHEMA_VERSION,
    kind: COOK_SHIFT_STATE_KIND,
    updatedAt: now,
    cooks: availability,
  };
}

export function availabilityOf(state: CookShiftState, cookId: string): CookAvailability | undefined {
  return state.cooks[cookId];
}

/** A cook can take work only while 'working' (not on break, not off shift). */
export function isCookAvailable(state: CookShiftState, cookId: string): boolean {
  return state.cooks[cookId] === 'working';
}

/** Mark a cook on break (true) or back from break (false). */
export function setCookOnBreak(
  state: CookShiftState,
  cookId: string,
  onBreak: boolean,
  now: string = new Date().toISOString(),
): CookShiftState {
  if (!(cookId in state.cooks)) throw new Error(`unknown cook "${cookId}"`);
  state.cooks[cookId] = onBreak ? 'break' : 'working';
  state.updatedAt = now;
  return state;
}

/** Mark a cook's shift as ended (the cook leaves the kitchen). */
export function endCookShift(
  state: CookShiftState,
  cookId: string,
  now: string = new Date().toISOString(),
): CookShiftState {
  if (!(cookId in state.cooks)) throw new Error(`unknown cook "${cookId}"`);
  state.cooks[cookId] = 'off_shift';
  state.updatedAt = now;
  return state;
}

// ---------------------------------------------------------------------------
// Handover.
// ---------------------------------------------------------------------------

export interface HandoverMove {
  dishId: string;
  fromCookId: string;
  toCookId: string;
  batched: boolean;
  reason: string;
}

export interface HandoverUnassigned {
  dishId: string;
  stationId: string;
  reason: string;
}

export interface HandoverResult {
  cookId: string;
  cause: 'break' | 'shift_end';
  /** Unstarted dishes moved to other cooks. */
  moved: HandoverMove[];
  /** Unstarted dishes left in place (no eligible available cook). */
  unassigned: HandoverUnassigned[];
  /** Started/done dishes that stayed on the departing cook, untouched. */
  kept: string[];
}

/**
 * Cooks that may receive handed-over dishes for a station: eligible per
 * US0423 (skilled, on shift, not head chef) AND currently available.
 */
export function handoverEligibleCooks(
  config: KitchenConfig,
  shiftState: CookShiftState,
  stationId: string,
  shiftId?: string,
  excludeCookId?: string,
): Cook[] {
  return eligibleCooks(config, stationId, shiftId).filter(
    (c) => c.id !== excludeCookId && isCookAvailable(shiftState, c.id),
  );
}

/**
 * Move every unstarted dish of `cookId`'s queue to eligible available cooks.
 *
 * `cause` is 'break' or 'shift_end' and is recorded in the result. Started
 * ('cooking') and 'done' dishes are never moved. When no eligible available
 * cook can take a dish, the dish stays in the departing cook's queue and is
 * reported under `unassigned` (fallback: nothing is lost or duplicated).
 *
 * Mutates and returns `queueState`.
 */
export function handoverQueue(
  config: KitchenConfig,
  queueState: CookQueueState,
  shiftState: CookShiftState,
  cookId: string,
  cause: 'break' | 'shift_end',
  options: { shiftId?: string; now?: string } = {},
): { state: CookQueueState; result: HandoverResult } {
  const now = options.now ?? new Date().toISOString();
  const queue = queueState.queues[cookId];
  if (!queue) throw new Error(`no queue for cook "${cookId}"`);

  const result: HandoverResult = { cookId, cause, moved: [], unassigned: [], kept: [] };

  // Snapshot the unstarted dishes first: the queue mutates as we move them.
  const unstarted = queue.dishes.filter((d) => d.status === 'queued');
  for (const dish of queue.dishes) {
    if (dish.status !== 'queued') result.kept.push(dish.dishId);
  }

  for (const dish of unstarted) {
    const candidates = handoverEligibleCooks(config, shiftState, dish.stationId, options.shiftId, cookId);

    // Batching first (US0423): a candidate already cooking/queued with the
    // same station + item takes the dish at no extra load.
    let target: Cook | undefined;
    let batched = false;
    let reason = '';
    for (const cook of candidates) {
      const candidateQueue = queueState.queues[cook.id];
      if (!candidateQueue) continue;
      const batch = candidateQueue.dishes.find(
        (d) => d.dishId !== dish.dishId && (d.status === 'cooking' || d.status === 'queued') && canBatch(d, dish),
      );
      if (batch) {
        target = cook;
        batched = true;
        reason = `batched with ${batch.dishId} already on ${cook.id}`;
        break;
      }
    }

    // Otherwise earliest feasible finish among available cooks, fairness ties.
    if (!target) {
      let best: { cook: Cook; finishAfterMinutes: number; queuedCount: number } | undefined;
      for (const cook of candidates) {
        const load = cookLoad(queueState, cook.id);
        const finishAfterMinutes = load.loadMinutes + dish.prepMinutes;
        if (
          !best ||
          finishAfterMinutes < best.finishAfterMinutes ||
          (finishAfterMinutes === best.finishAfterMinutes && load.queuedCount < best.queuedCount)
        ) {
          best = { cook, finishAfterMinutes, queuedCount: load.queuedCount };
        }
      }
      if (best) {
        target = best.cook;
        reason = `earliest finish on ${best.cook.id} (queue load + ${dish.prepMinutes} min prep)`;
      }
    }

    if (!target) {
      // Fallback: no eligible available cook — the dish stays where it is.
      result.unassigned.push({
        dishId: dish.dishId,
        stationId: dish.stationId,
        reason: `no eligible available cook for station "${dish.stationId}"`,
      });
      continue;
    }

    removeDishFromQueue(queueState, cookId, dish.dishId, now);
    addDishToQueue(queueState, target.id, dish as Omit<QueuedDish, 'status' | 'cookId' | 'enqueuedAt'>, now);
    result.moved.push({
      dishId: dish.dishId,
      fromCookId: cookId,
      toCookId: target.id,
      batched,
      reason,
    });
  }

  queueState.updatedAt = now;
  return { state: queueState, result };
}

/**
 * Convenience: a cook goes on break — mark the availability and hand the
 * unstarted queue over in one call.
 */
export function cookGoesOnBreak(
  config: KitchenConfig,
  queueState: CookQueueState,
  shiftState: CookShiftState,
  cookId: string,
  options: { shiftId?: string; now?: string } = {},
): { queueState: CookQueueState; shiftState: CookShiftState; result: HandoverResult } {
  const now = options.now ?? new Date().toISOString();
  setCookOnBreak(shiftState, cookId, true, now);
  const { state, result } = handoverQueue(config, queueState, shiftState, cookId, 'break', { ...options, now });
  return { queueState: state, shiftState, result };
}

/**
 * Convenience: a cook's shift ends — mark the availability and hand the
 * unstarted queue over in one call.
 */
export function cookShiftEnds(
  config: KitchenConfig,
  queueState: CookQueueState,
  shiftState: CookShiftState,
  cookId: string,
  options: { shiftId?: string; now?: string } = {},
): { queueState: CookQueueState; shiftState: CookShiftState; result: HandoverResult } {
  const now = options.now ?? new Date().toISOString();
  endCookShift(shiftState, cookId, now);
  const { state, result } = handoverQueue(config, queueState, shiftState, cookId, 'shift_end', { ...options, now });
  return { queueState: state, shiftState, result };
}
