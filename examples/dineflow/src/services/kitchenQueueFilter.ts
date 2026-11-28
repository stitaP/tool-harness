// US04210: Cook per-cook kitchen display queue filter (epic MF042 "Kitchen
// allotment and operations").
// Plain TypeScript module in src/services/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 43: cook | cook app (kitchen display per cook, tablet or phone) |
//            "Only my queue, in order; start / done per dish; my prep timer;
//            a bump when a dish is reassigned to me."
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kitchenQueue.ts (US0422): CookQueueState, QueuedDish,
//     QueuedDishStatus, queueForCook, startDish, markDishDone — the shared
//     queue state this filter reads and updates.
//   - src/modules/kitchenWorkflow.ts (US0425): cookStartDish / cookMarkDishDone
//     are the cook-side status actions; this service applies the same status
//     transitions on the plain queue state for the display.
//
// Filtering rules (defined here, per the card):
//   - A cook's display shows ONLY the dishes whose cookId equals the viewing
//     cook's id — dishes assigned to any other cook are never visible.
//   - Queue order is the queue's own order (oldest first, as enqueued by
//     allotment US0423); each entry carries a 1-based position.
//   - Status actions per dish: 'queued' -> start (cooking), 'cooking' ->
//     done, 'done' -> none. A status change updates the shared queue state
//     via startDish / markDishDone (US0422).
//   - Undo: resetCookQueueDisplay returns the unfiltered shared state.

import type {
  CookQueueState,
  QueuedDish,
  QueuedDishStatus,
} from '../modules/kitchenQueue.ts';
import {
  markDishDone,
  queueForCook,
  startDish,
} from '../modules/kitchenQueue.ts';

// ---------------------------------------------------------------------------
// Per-cook filtered view.
// ---------------------------------------------------------------------------

/** One entry of the cook's display: the dish plus its 1-based queue position. */
export interface CookQueueViewEntry {
  /** 1-based position in the cook's own queue (1 = next up). */
  position: number;
  dish: QueuedDish;
}

/**
 * The dishes assigned to exactly one cook — every other cook's dishes are
 * filtered out. Returns an empty array when the cook has no queue in the
 * state (the display then shows nothing, never another cook's queue).
 */
export function filterQueueByCook(state: CookQueueState, cookId: string): QueuedDish[] {
  const queue = queueForCook(state, cookId);
  if (!queue) return [];
  return queue.dishes.filter((d) => d.cookId === cookId);
}

/**
 * The cook's display queue: only the cook's own dishes, in queue order, each
 * with its 1-based position. This is what the cook app renders (spec line 43:
 * "only my queue, in order").
 */
export function cookQueueView(state: CookQueueState, cookId: string): CookQueueViewEntry[] {
  return filterQueueByCook(state, cookId).map((dish, index) => ({
    position: index + 1,
    dish,
  }));
}

/** True when the view contains no dish from any other cook. */
export function isCookQueueIsolated(state: CookQueueState, cookId: string): boolean {
  return cookQueueView(state, cookId).every((e) => e.dish.cookId === cookId);
}

// ---------------------------------------------------------------------------
// Status actions.
// ---------------------------------------------------------------------------

/**
 * The status actions the cook may take on a dish right now:
 *   'queued'   -> ['cooking']  (start)
 *   'cooking'  -> ['done']     (mark done)
 *   'done'     -> []           (nothing left to do)
 */
export function availableStatusActions(dish: QueuedDish): QueuedDishStatus[] {
  if (dish.status === 'queued') return ['cooking'];
  if (dish.status === 'cooking') return ['done'];
  return [];
}

export interface StatusChangeResult {
  ok: boolean;
  /** The updated shared queue state (same object, mutated). */
  state: CookQueueState;
  reason: string;
}

/**
 * Apply a cook status action to the shared queue state (card step 3: update
 * queue state after status change). Only dishes in the acting cook's own
 * queue can be changed — a dish of another cook is refused, so the display
 * can never mutate another cook's queue.
 */
export function applyCookStatusChange(
  state: CookQueueState,
  cookId: string,
  dishId: string,
  action: QueuedDishStatus,
  now: string = new Date().toISOString(),
): StatusChangeResult {
  const queue = queueForCook(state, cookId);
  const dish = queue?.dishes.find((d) => d.dishId === dishId);
  if (!queue || !dish) {
    return { ok: false, state, reason: `dish "${dishId}" is not in cook "${cookId}"'s queue` };
  }
  if (dish.cookId !== cookId) {
    return { ok: false, state, reason: `dish "${dishId}" is not assigned to cook "${cookId}"` };
  }
  if (!availableStatusActions(dish).includes(action)) {
    return {
      ok: false,
      state,
      reason: `dish "${dishId}" (status "${dish.status}") cannot move to "${action}"`,
    };
  }
  if (action === 'cooking') startDish(state, cookId, dishId, now);
  else if (action === 'done') markDishDone(state, cookId, dishId, now);
  return { ok: true, state, reason: `dish "${dishId}" is now "${action}"` };
}

// ---------------------------------------------------------------------------
// Undo: reset the display to the unfiltered queue.
// ---------------------------------------------------------------------------

/**
 * Undo for the cook display (card "how to undo it"): returns the shared
 * queue state unfiltered — every cook's queue, exactly as it is. The filter
 * is a pure read, so resetting the display is just handing back the whole
 * state.
 */
export function resetCookQueueDisplay(state: CookQueueState): CookQueueState {
  return state;
}
