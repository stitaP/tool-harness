// US04210 — Cook per-cook kitchen display queue screen (epic MF042 / E3).
// Plain Node.js ES module driving the cook app screen: the cook sees ONLY
// their own assigned queue, in order, with start / done status actions.
// All logic lives in src/services/kitchenQueueFilter.ts.
//
// Spec line 43: cook | cook app (kitchen display per cook, tablet or phone) |
// "Only my queue, in order; start / done per dish; my prep timer; a bump when
// a dish is reassigned to me."

import type { CookQueueState, QueuedDishStatus } from '../../modules/kitchenQueue.ts';
import {
  applyCookStatusChange,
  availableStatusActions,
  cookQueueView,
  filterQueueByCook,
  isCookQueueIsolated,
  resetCookQueueDisplay,
  type CookQueueViewEntry,
  type StatusChangeResult,
} from '../../services/kitchenQueueFilter.ts';

export interface CookQueueSession {
  /** The cook this display belongs to (owner input: cook ID). */
  cookId: string;
  openedAt: string;
}

/** Open the cook's kitchen display session for one cook. */
export function openCookQueue(cookId: string): CookQueueSession {
  if (!cookId || typeof cookId !== 'string') throw new Error('openCookQueue requires a cook id');
  return { cookId, openedAt: new Date().toISOString() };
}

/**
 * Step 1 + 2: the queue the cook sees — only their own dishes, in order,
 * each with its 1-based position and the status actions available on it.
 */
export function cookDisplayQueue(
  session: CookQueueSession,
  state: CookQueueState,
): { position: number; dishId: string; kotId: string; status: QueuedDishStatus; actions: QueuedDishStatus[] }[] {
  return cookQueueView(state, session.cookId).map((entry: CookQueueViewEntry) => ({
    position: entry.position,
    dishId: entry.dish.dishId,
    kotId: entry.dish.kotId,
    status: entry.dish.status,
    actions: availableStatusActions(entry.dish),
  }));
}

/**
 * Step 3: apply a status action (start / done) from the cook's display and
 * update the shared queue state. Refuses dishes that are not in this cook's
 * queue.
 */
export function cookQueueStatusAction(
  session: CookQueueSession,
  state: CookQueueState,
  dishId: string,
  action: QueuedDishStatus,
  now?: string,
): StatusChangeResult {
  return applyCookStatusChange(state, session.cookId, dishId, action, now);
}

/** Undo: reset the display to the unfiltered queue. */
export function resetCookDisplay(session: CookQueueSession, state: CookQueueState): CookQueueState {
  return resetCookQueueDisplay(state);
}

export {
  cookQueueView,
  filterQueueByCook,
  isCookQueueIsolated,
  availableStatusActions,
};
