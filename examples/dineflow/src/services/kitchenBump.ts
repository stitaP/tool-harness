// US04211 — Kitchen prep timer and bump reassignment alert (epic MF042 / E3).
// Plain TypeScript service module, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 43: cook | cook app | "Only my queue, in order; start / done per
//            dish; my prep timer; a bump when a dish is reassigned to me."
//   line 93: the queue simulation is recalculated on every change (…,
//            reassignment, …).
//
// Card US04211 steps:
//   1. Start prep timer for assigned dish.
//   2. Detect reassignment event.
//   3. Trigger bump alert to previous cook.
//   4. Update reassigned cook queue.
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kitchenWorkflow.ts (US0425): cookStartDish, prepTimerFor,
//     recordBump, KitchenWorkflowState — the prep timer and the bump event.
//   - src/modules/kitchen/allotment.ts (US0424): reassignDish — the
//     reassignment event the bump alert is triggered from.
//   - src/services/kitchenQueueFilter.ts (US04210): cookQueueView — the
//     reassigned cook's updated queue.

import type { KitchenConfig } from '../modules/kitchen.ts';
import { reassignDish } from '../modules/kitchen/allotment.ts';
import type { CookQueueState, QueuedDish } from '../modules/kitchenQueue.ts';
import { queueForCook } from '../modules/kitchenQueue.ts';
import type {
  KitchenWorkflowEvent,
  KitchenWorkflowState,
  PrepTimer,
  WorkflowActionResult,
} from '../modules/kitchenWorkflow.ts';
import {
  cookStartDish,
  prepTimerFor,
  recordBump,
} from '../modules/kitchenWorkflow.ts';
import { cookQueueView } from './kitchenQueueFilter.ts';

// ---------------------------------------------------------------------------
// Bump alert state.
// ---------------------------------------------------------------------------

export interface BumpAlert {
  alertId: string;
  dishId: string;
  kotId: string;
  /** The previous cook the dish was reassigned away from (gets the bump). */
  fromCookId: string;
  /** The cook the dish was reassigned to. */
  toCookId: string;
  /** ISO timestamp of the reassignment. */
  at: string;
  /** Human-readable alert text for the previous cook's display. */
  message: string;
  /** False once the previous cook has seen/cleared the alert. */
  cleared: boolean;
}

export interface KitchenBumpState {
  schemaVersion: number;
  kind: string;
  alerts: BumpAlert[];
}

export const KITCHEN_BUMP_STATE_KIND = 'kitchen-bump';
export const KITCHEN_BUMP_SCHEMA_VERSION = 1;

export function createKitchenBumpState(): KitchenBumpState {
  return {
    schemaVersion: KITCHEN_BUMP_SCHEMA_VERSION,
    kind: KITCHEN_BUMP_STATE_KIND,
    alerts: [],
  };
}

// ---------------------------------------------------------------------------
// Step 1: start the prep timer for an assigned dish.
// ---------------------------------------------------------------------------

export interface PrepTimerStart {
  action: WorkflowActionResult;
  timer?: PrepTimer;
}

/**
 * Start the prep timer for a dish assigned to a cook: records the start
 * (startedAt) via cookStartDish (US0425) and returns the running prep timer.
 */
export function startPrepTimer(
  state: KitchenWorkflowState,
  cookId: string,
  dishId: string,
  options: { now?: string; config?: KitchenConfig; nowMs?: number } = {},
): PrepTimerStart {
  const action = cookStartDish(state, cookId, dishId, options);
  if (!action.ok) return { action };
  const timer = prepTimerFor(
    state,
    cookId,
    dishId,
    options.config,
    options.nowMs ?? (options.now ? Date.parse(options.now) : Date.now()),
  );
  return { action, timer };
}

// ---------------------------------------------------------------------------
// Steps 2 + 3: detect the reassignment event and trigger the bump alert.
// ---------------------------------------------------------------------------

export interface ReassignmentBump {
  ok: boolean;
  reason: string;
  fromCookId?: string;
  toCookId?: string;
  /** The bump event recorded in the workflow event log. */
  event?: KitchenWorkflowEvent;
  /** The bump alert raised for the previous cook. */
  alert?: BumpAlert;
}

/**
 * Detect a reassignment event (head-chef reassignDish, US0424) and trigger a
 * bump alert to the previous cook. Records the 'bump' workflow event and
 * appends the alert to the bump state.
 */
export function detectReassignmentAndBump(
  config: KitchenConfig,
  state: KitchenWorkflowState,
  bumpState: KitchenBumpState,
  dishId: string,
  toCookId: string,
  actorRole: string,
  options: { shiftId?: string; now?: string } = {},
): ReassignmentBump {
  const now = options.now ?? new Date().toISOString();
  const { result } = reassignDish(config, state.queueState, dishId, toCookId, actorRole, {
    shiftId: options.shiftId,
    now,
  });
  if (!result.ok || result.fromCookId === undefined) {
    return { ok: false, reason: result.reason };
  }
  const fromCookId = result.fromCookId;
  const event = recordBump(state, dishId, toCookId, fromCookId, now);
  const queue = queueForCook(state.queueState, toCookId);
  const dish = queue?.dishes.find((d) => d.dishId === dishId);
  const alert: BumpAlert = {
    alertId: `bump-${dishId}-${now}`,
    dishId,
    kotId: dish?.kotId ?? event.kotId,
    fromCookId,
    toCookId,
    at: now,
    message: `BUMP: dish ${dishId} (KOT ${dish?.kotId ?? event.kotId}) was reassigned from you to ${toCookId}`,
    cleared: false,
  };
  bumpState.alerts.push(alert);
  return { ok: true, reason: result.reason, fromCookId, toCookId, event, alert };
}

// ---------------------------------------------------------------------------
// Step 4: the reassigned cook's updated queue.
// ---------------------------------------------------------------------------

/** The reassigned cook's queue after the move (US04210 cookQueueView). */
export function reassignedCookQueue(state: KitchenWorkflowState, cookId: string) {
  return cookQueueView(state.queueState, cookId);
}

// ---------------------------------------------------------------------------
// Cook-side views of pending bump alerts.
// ---------------------------------------------------------------------------

/** Pending (uncleared) bump alerts for one cook. */
export function bumpAlertsForCook(bumpState: KitchenBumpState, cookId: string): BumpAlert[] {
  return bumpState.alerts.filter((a) => a.fromCookId === cookId && !a.cleared);
}

// ---------------------------------------------------------------------------
// Undo: clear bump alert(s) and reset prep timer state.
// ---------------------------------------------------------------------------

/** Clear one alert, or all of a cook's pending alerts when alertId is omitted. */
export function clearBumpAlert(
  bumpState: KitchenBumpState,
  cookId: string,
  alertId?: string,
): number {
  let cleared = 0;
  for (const alert of bumpState.alerts) {
    if (alert.fromCookId === cookId && !alert.cleared && (alertId === undefined || alert.alertId === alertId)) {
      alert.cleared = true;
      cleared += 1;
    }
  }
  return cleared;
}

/**
 * Reset the prep timer state of a dish: back to 'queued' with no startedAt,
 * so a fresh prep timer can be started for it.
 */
export function resetPrepTimerState(
  state: KitchenWorkflowState,
  cookId: string,
  dishId: string,
): boolean {
  const queue = queueForCook(state.queueState, cookId);
  const dish: QueuedDish | undefined = queue?.dishes.find((d) => d.dishId === dishId);
  if (!dish) return false;
  dish.status = 'queued';
  delete dish.startedAt;
  delete dish.doneAt;
  return true;
}

export type { CookQueueState };
