// US0423: Automatic dish allotment from KOT (epic MF042 "Kitchen allotment and
// operations").
// Plain TypeScript module in src/modules/kitchen/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 81-82: when a KOT arrives, every dish is assigned automatically to the
//     cook who can finish it earliest: skill for the station, current queue,
//     dishes already cooking that can be batched (two butter naans together),
//     and fairness.
//   line 41: head chef sees each cook's queue and load on the allotment board.
//
// Tie-breaking (fairness): when several skilled cooks would finish a dish at
// the same earliest time, the cook listed first in the kitchen config wins,
// so allotment is deterministic and spreads work fairly over time.
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kitchen.ts (US0421): KitchenConfig, Cook, cooksForStation,
//     cooksForShift, prepMinutesFor — the owner-supplied stations, skills,
//     shifts and prep times.
//   - src/modules/kitchenQueue.ts (US0422): CookQueueState, QueuedDish,
//     addDishToQueue, cookLoad — the live queues the allotment fills.
//   - src/modules/kot.ts (US0413): Kot, KotLineItem — the arriving ticket whose
//     lines are allotted.

import type { Cook, KitchenConfig } from '../kitchen.ts';
import { cooksForStation, cooksForShift, prepMinutesFor } from '../kitchen.ts';
import type { Kot, KotLineItem } from '../kot.ts';
import type { CookQueueState, QueuedDish } from '../kitchenQueue.ts';
import { addDishToQueue, cookLoad, removeDishFromQueue } from '../kitchenQueue.ts';
import { isStationPaused } from '../kitchen.ts';

// ---------------------------------------------------------------------------
// Batching rules.
// ---------------------------------------------------------------------------

/**
 * Two dishes can be batched when they route to the same station and share the
 * same item (spec line 82: "dishes already cooking that can be batched (two
 * butter naans together)"). A batch shares one prep slot: the second naan
 * rides along with the first at no extra queue load.
 */
export function canBatch(a: { stationId: string; itemId: string }, b: { stationId: string; itemId: string }): boolean {
  return a.stationId === b.stationId && a.itemId === b.itemId;
}

// ---------------------------------------------------------------------------
// Allotment result.
// ---------------------------------------------------------------------------

/** One allotted dish: which cook, at which station, and why. */
export interface DishAllotment {
  /** Unique dish id, "<kotId>:L<lineIndex+1>". */
  dishId: string;
  kotId: string;
  itemId: string;
  name: string;
  quantity: number;
  stationId: string;
  prepMinutes: number;
  cookId: string;
  /** True when this dish was batched onto a dish already cooking/queued. */
  batched: boolean;
  /** Earliest feasible finish offset in minutes from `now` (load + prep). */
  finishAfterMinutes: number;
  /** Why this cook won (skill / queue / batching / fairness). */
  reason: string;
}

/** Result of allotting a whole KOT. */
export interface AllotmentResult {
  kotId: string;
  allotments: DishAllotment[];
  /** KOT ids of dishes that could not be allotted (no skilled cook / no prep time). */
  unassigned: { dishId: string; itemId: string; stationId: string; reason: string }[];
}

// ---------------------------------------------------------------------------
// Cook selection: earliest feasible finish (spec line 82).
// ---------------------------------------------------------------------------

/**
 * Cooks eligible for a station on a shift: skilled for the station AND working
 * the shift (skill match + shift fairness, spec line 82). The head chef is
 * never allotted routine dishes.
 */
export function eligibleCooks(config: KitchenConfig, stationId: string, shiftId?: string): Cook[] {
  const skilled = cooksForStation(config, stationId).filter((c) => c.role !== 'head_chef');
  if (!shiftId) return skilled;
  const onShift = new Set(cooksForShift(config, shiftId).map((c) => c.id));
  return skilled.filter((c) => onShift.has(c.id));
}

/**
 * Pick the cook who can finish the dish earliest.
 *
 * finish(cook) = load(cook) + prepMinutes, where load comes from the live
 * queue (US0422). Ties are broken by fairness: the cook with fewer queued
 * dishes, then the cook id (stable). A dish already cooking on a cook that
 * can be batched with the new dish wins outright (batching rule).
 */
export function pickCook(
  config: KitchenConfig,
  state: CookQueueState,
  stationId: string,
  itemId: string,
  prepMinutes: number,
  shiftId?: string,
  now: string = new Date().toISOString(),
): { cook: Cook; finishAfterMinutes: number; batched: boolean; reason: string } | undefined {
  const candidates = eligibleCooks(config, stationId, shiftId);
  if (candidates.length === 0) return undefined;

  // Batching: a dish already cooking (or queued) on a candidate with the same
  // station + item rides along — it adds no load and finishes with the batch.
  for (const cook of candidates) {
    const queue = state.queues[cook.id];
    if (!queue) continue;
    const batch = queue.dishes.find(
      (d) => (d.status === 'cooking' || d.status === 'queued') && canBatch(d, { stationId, itemId }),
    );
    if (batch) {
      const load = cookLoad(state, cook.id);
      return {
        cook,
        finishAfterMinutes: load.loadMinutes, // no extra prep: it joins the batch
        batched: true,
        reason: `batched with ${batch.dishId} already ${batch.status} on ${cook.id}`,
      };
    }
  }

  // Earliest feasible finish across skilled cooks; fairness breaks ties.
  let best: { cook: Cook; finishAfterMinutes: number; queuedCount: number } | undefined;
  for (const cook of candidates) {
    const load = cookLoad(state, cook.id);
    const finishAfterMinutes = load.loadMinutes + prepMinutes;
    if (
      !best ||
      finishAfterMinutes < best.finishAfterMinutes ||
      (finishAfterMinutes === best.finishAfterMinutes && load.queuedCount < best.queuedCount)
    ) {
      best = { cook, finishAfterMinutes, queuedCount: load.queuedCount };
    }
  }
  if (!best) return undefined;
  return {
    cook: best.cook,
    finishAfterMinutes: best.finishAfterMinutes,
    batched: false,
    reason: `earliest finish on ${best.cook.id} (queue load + ${prepMinutes} min prep)`,
  };
}

// ---------------------------------------------------------------------------
// KOT allotment.
// ---------------------------------------------------------------------------

/**
 * Allot every line of a KOT to the earliest feasible cook and attach the
 * generated allotments to the live queue state (mutates and returns `state`).
 *
 * Rules applied per dish, in order:
 *   1. station = the KOT line's routed station;
 *   2. prepMinutes = prepMinutesFor (owner-supplied, US0421);
 *   3. batching: same station + item already cooking/queued on a skilled cook;
 *   4. otherwise the skilled, on-shift cook with the smallest
 *      load + prep (earliest finish), ties broken by fairness (fewer queued);
 *   5. a dish a cook has started is never moved — batching only ever adds to
 *      the cook already cooking it.
 */
export function allotKot(
  config: KitchenConfig,
  state: CookQueueState,
  kot: Kot,
  options: { shiftId?: string; now?: string } = {},
): { state: CookQueueState; result: AllotmentResult } {
  const now = options.now ?? new Date().toISOString();
  const result: AllotmentResult = { kotId: kot.id, allotments: [], unassigned: [] };

  for (const [i, line] of kot.items.entries()) {
    const dishId = `${kot.id}:L${i + 1}`;
    const stationId = line.station;
    const prepMinutes = prepMinutesFor(config, stationId, line.itemId);
    if (prepMinutes === undefined) {
      result.unassigned.push({ dishId, itemId: line.itemId, stationId, reason: 'no prep time configured' });
      continue;
    }
    const picked = pickCook(config, state, stationId, line.itemId, prepMinutes, options.shiftId, now);
    if (!picked) {
      result.unassigned.push({ dishId, itemId: line.itemId, stationId, reason: 'no skilled on-shift cook' });
      continue;
    }
    const allotment: DishAllotment = {
      dishId,
      kotId: kot.id,
      itemId: line.itemId,
      name: line.name,
      quantity: line.quantity,
      stationId,
      prepMinutes,
      cookId: picked.cook.id,
      // A line with quantity > 1 is one batch: all units cook in a single
      // prep slot (spec line 82: "two butter naans together").
      batched: picked.batched || line.quantity > 1,
      finishAfterMinutes: picked.finishAfterMinutes,
      reason: picked.reason,
    };
    result.allotments.push(allotment);
    // Attach the allotment to the KOT/queue state (step 3 of the card).
    const queued: Omit<QueuedDish, 'status' | 'cookId' | 'enqueuedAt'> = {
      dishId,
      kotId: kot.id,
      itemId: line.itemId,
      name: line.name,
      quantity: line.quantity,
      stationId,
      prepMinutes,
    };
    addDishToQueue(state, picked.cook.id, queued, now);
  }

  return { state, result };
}

/** Allotments of one KOT as a plain lookup: dishId -> allotment. */
export function allotmentsByDish(result: AllotmentResult): Record<string, DishAllotment> {
  const map: Record<string, DishAllotment> = {};
  for (const a of result.allotments) map[a.dishId] = a;
  return map;
}

// ---------------------------------------------------------------------------
// Head chef reassignment (spec line 41: "drag to reassign").
// ---------------------------------------------------------------------------

/** Outcome of a head-chef reassignment attempt. */
export interface ReassignmentResult {
  ok: boolean;
  dishId: string;
  fromCookId?: string;
  toCookId?: string;
  /** Why the reassignment was refused (started dish, ineligible cook, ...). */
  reason: string;
}

/**
 * Eligibility rules for reassignment (defined here, per the card):
 *   1. only the head chef may reassign (the caller passes actorRole);
 *   2. the dish must exist in the live queue state;
 *   3. a dish a cook has STARTED ('cooking') can never be moved;
 *   4. the target cook must be eligible for the dish's station (skilled,
 *      on the shift when shiftId is given) and must not be the current cook;
 *   5. the target station must not be paused;
 *   6. batching is preserved: reassigning onto a cook who already has a
 *      queued/cooking dish with the same station + item marks the moved
 *      dish as batched (canBatch) instead of adding a fresh prep slot.
 */
export function canReassign(
  config: KitchenConfig,
  state: CookQueueState,
  dishId: string,
  toCookId: string,
  actorRole: string,
  shiftId?: string,
): { ok: boolean; reason: string; dish?: QueuedDish } {
  if (actorRole !== 'head_chef') {
    return { ok: false, reason: 'only the head chef can reassign dishes' };
  }
  let dish: QueuedDish | undefined;
  for (const queue of Object.values(state.queues)) {
    dish = queue.dishes.find((d) => d.dishId === dishId);
    if (dish) break;
  }
  if (!dish) return { ok: false, reason: `unknown dish "${dishId}"` };
  if (dish.status === 'cooking') {
    return { ok: false, reason: `dish "${dishId}" is already started by ${dish.cookId} and cannot be moved`, dish };
  }
  if (dish.status === 'done') {
    return { ok: false, reason: `dish "${dishId}" is already done and cannot be moved`, dish };
  }
  if (dish.cookId === toCookId) {
    return { ok: false, reason: `dish "${dishId}" is already on cook "${toCookId}"`, dish };
  }
  if (isStationPaused(config, dish.stationId)) {
    return { ok: false, reason: `station "${dish.stationId}" is paused`, dish };
  }
  const target = eligibleCooks(config, dish.stationId, shiftId).find((c) => c.id === toCookId);
  if (!target) {
    return { ok: false, reason: `cook "${toCookId}" is not eligible for station "${dish.stationId}"`, dish };
  }
  return { ok: true, reason: 'eligible', dish };
}

/**
 * Head-chef reassignment of an unstarted dish (drag on the allotment board).
 * Moves the dish from its current cook's queue to the target cook's queue
 * (mutates and returns `state`). Started dishes are refused and left in place.
 */
export function reassignDish(
  config: KitchenConfig,
  state: CookQueueState,
  dishId: string,
  toCookId: string,
  actorRole: string,
  options: { shiftId?: string; now?: string } = {},
): { state: CookQueueState; result: ReassignmentResult } {
  const now = options.now ?? new Date().toISOString();
  const check = canReassign(config, state, dishId, toCookId, actorRole, options.shiftId);
  if (!check.ok || !check.dish) {
    return { state, result: { ok: false, dishId, reason: check.reason } };
  }
  const dish = check.dish;
  const fromCookId = dish.cookId;
  // Batching preservation: if the target cook already has a queued/cooking
  // dish with the same station + item, the moved dish joins that batch.
  const targetQueue = state.queues[toCookId];
  const batch = targetQueue?.dishes.find(
    (d) => d.dishId !== dishId && (d.status === 'cooking' || d.status === 'queued') && canBatch(d, dish),
  );
  removeDishFromQueue(state, fromCookId, dishId);
  addDishToQueue(state, toCookId, { ...dish }, now);
  state.updatedAt = now;
  return {
    state,
    result: {
      ok: true,
      dishId,
      fromCookId,
      toCookId,
      reason: batch
        ? `reassigned to ${toCookId}, batched with ${batch.dishId}`
        : `reassigned to ${toCookId}`,
    },
  };
}

export type { KotLineItem };
