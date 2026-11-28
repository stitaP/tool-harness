// US04211 — Cook bump alert screen (epic MF042 / E3).
// Plain TypeScript app module for the cook app (kitchen display per cook).
//
// Spec line 43: cook | cook app | "… my prep timer; a bump when a dish is
// reassigned to me."
//
// Reuse: src/services/kitchenBump.ts (this card) on top of
// src/modules/kitchenWorkflow.ts (US0425) and src/services/kitchenQueueFilter.ts
// (US04210). The screen renders the cook's prep timer and the pending bump
// alerts; live updates arrive over the SSE channel (the caller wires it).

import type { KitchenConfig } from '../../modules/kitchen.ts';
import type { KitchenWorkflowState, PrepTimer } from '../../modules/kitchenWorkflow.ts';
import { prepTimerFor } from '../../modules/kitchenWorkflow.ts';
import type { BumpAlert, KitchenBumpState } from '../../services/kitchenBump.ts';
import {
  bumpAlertsForCook,
  reassignedCookQueue,
  startPrepTimer,
} from '../../services/kitchenBump.ts';

export interface BumpAlertSession {
  /** The cook this bump-alert display belongs to (owner input: cook ID). */
  cookId: string;
  openedAt: string;
}

export function openBumpAlertSession(cookId: string, now: string = new Date().toISOString()): BumpAlertSession {
  return { cookId, openedAt: now };
}

export interface BumpAlertView {
  cookId: string;
  /** Pending bump alerts for this cook (uncleared). */
  alerts: BumpAlert[];
  /** The cook's current queue (updated after a reassignment). */
  queue: ReturnType<typeof reassignedCookQueue>;
  /** Prep timer of the cook's currently cooking dish, if any. */
  activeTimer?: PrepTimer;
}

/**
 * The bump-alert screen payload for a cook: pending bump alerts, the updated
 * queue, and the prep timer of the dish currently cooking.
 */
export function bumpAlertView(
  state: KitchenWorkflowState,
  bumpState: KitchenBumpState,
  cookId: string,
  config?: KitchenConfig,
  nowMs: number = Date.now(),
): BumpAlertView {
  const queue = reassignedCookQueue(state, cookId);
  const cooking = queue.find((entry) => entry.dish.status === 'cooking');
  const activeTimer = cooking
    ? prepTimerFor(state, cookId, cooking.dish.dishId, config, nowMs)
    : undefined;
  return {
    cookId,
    alerts: bumpAlertsForCook(bumpState, cookId),
    queue,
    activeTimer,
  };
}

/** Start the prep timer for the cook's next queued dish (card step 1). */
export function startNextPrepTimer(
  state: KitchenWorkflowState,
  cookId: string,
  options: { now?: string; config?: KitchenConfig; nowMs?: number } = {},
) {
  const queue = reassignedCookQueue(state, cookId);
  const next = queue.find((entry) => entry.dish.status === 'queued');
  if (!next) return { action: { ok: false, reason: `no queued dish for cook "${cookId}"` } };
  return startPrepTimer(state, cookId, next.dish.dishId, options);
}
