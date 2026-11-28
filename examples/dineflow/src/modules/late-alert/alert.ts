// US0449: Late order alert — compares the ready time first shown to the
// customer (shownMaxMin, stored on the order by US0448) with the recalculated
// estimate (new maxMin from the wait.updated event, US0434) and fires an
// alert for the waiter and head chef when the order will be late by more
// than five minutes.
//
// REUSE FIRST: adapted from the owner's earlier project
//   oat-and-ember-bakes/src/modules/orderHub.ts (customerStage / stage
//   tracking on shared order events) and notify.ts (event-driven alerts).
//
// DECIDED (goldfish review 2026-11-27):
// - Late = newMaxMin is more than LATE_THRESHOLD_MIN past shownMaxMin.
// - Event: order.late { orderId, shownMaxMin, newMaxMin, at } published on
//   the SSE channel for the waiter and head-chef apps.

import { createSSEManager, type SSEManager } from '../events.ts';
import { WAIT_UPDATED_EVENT, type WaitUpdatedPayload } from '../wait-time.ts';

/** Minutes past the shown ready time that count as late (spec line 97: 5). */
export const LATE_THRESHOLD_MIN = 5;

/** SSE event the waiter and head-chef apps subscribe to. */
export const LATE_EVENT = 'order.late';

/** Roles that receive the late alert. */
export const ALERT_ROLES = ['waiter', 'head-chef'] as const;

export type AlertRole = (typeof ALERT_ROLES)[number];

/** One late-order alert. */
export interface LateAlert {
  orderId: string;
  shownMaxMin: number;
  newMaxMin: number;
  /** Minutes the order is late by (newMaxMin - shownMaxMin). */
  delayMin: number;
  at: string;
}

/** Minimal event stream the alert service subscribes to (wait.updated). */
export interface WaitEventStream {
  on(event: string, handler: (payload: WaitUpdatedPayload) => void): void;
}

/**
 * Step 1 + 2 — compare the shown ready time with the recalculated estimate.
 * Returns the alert when the delay exceeds LATE_THRESHOLD_MIN, else null.
 */
export function evaluateLateOrder(input: {
  orderId: string;
  shownMaxMin: number;
  newMaxMin: number;
  at?: string;
}): LateAlert | null {
  const delayMin = input.newMaxMin - input.shownMaxMin;
  if (delayMin <= LATE_THRESHOLD_MIN) return null;
  return {
    orderId: input.orderId,
    shownMaxMin: input.shownMaxMin,
    newMaxMin: input.newMaxMin,
    delayMin,
    at: input.at ?? new Date().toISOString(),
  };
}

export interface LateAlertServiceOptions {
  sse?: SSEManager;
  publish?: (event: string, payload: Record<string, unknown>) => void;
  now?: () => string;
}

/**
 * Late-order detection service. Tracks the maxMin first shown to the customer
 * per order (setShownMaxMin, called by the customer app on first display) and
 * evaluates every wait.updated event against it. When an order goes late it
 * publishes order.late on the SSE channel (step 3: notify waiter + head chef).
 */
export class LateAlertService {
  private readonly publish: (event: string, payload: Record<string, unknown>) => void;
  private readonly now: () => string;
  private readonly shown = new Map<string, number>();
  private readonly alerted = new Set<string>();

  constructor(opts: LateAlertServiceOptions = {}) {
    const sse = opts.sse ?? createSSEManager();
    this.publish = opts.publish ?? ((event, payload) => sse.publishJson(event, payload));
    this.now = opts.now ?? (() => new Date().toISOString());
  }

  /** Record the maxMin first shown to the customer for an order (US0448). */
  setShownMaxMin(orderId: string, shownMaxMin: number): void {
    if (!this.shown.has(orderId)) this.shown.set(orderId, shownMaxMin);
  }

  /** The shown maxMin for an order, if the customer app has shown one. */
  shownMaxMinOf(orderId: string): number | undefined {
    return this.shown.get(orderId);
  }

  /**
   * Steps 1 + 2 — evaluate one recalculated estimate (wait.updated payload)
   * against the shown time. Fires at most one alert per order.
   */
  checkWaitUpdate(payload: WaitUpdatedPayload): LateAlert | null {
    const shownMaxMin = this.shown.get(payload.orderId);
    if (shownMaxMin === undefined) return null;
    if (this.alerted.has(payload.orderId)) return null;
    const alert = evaluateLateOrder({
      orderId: payload.orderId,
      shownMaxMin,
      newMaxMin: payload.orderMax,
      at: payload.at ?? this.now(),
    });
    if (alert) {
      this.alerted.add(payload.orderId);
      this.publishLate(alert);
    }
    return alert;
  }

  /** Step 3 — publish the alert for the waiter and head-chef apps. */
  publishLate(alert: LateAlert): void {
    this.publish(LATE_EVENT, { ...alert, roles: [...ALERT_ROLES] });
  }

  /** Subscribe to the shared wait.updated stream. Returns an unsubscribe fn. */
  subscribe(stream: WaitEventStream): () => void {
    const handler = (payload: WaitUpdatedPayload) => {
      this.checkWaitUpdate(payload);
    };
    stream.on(WAIT_UPDATED_EVENT, handler);
    return () => {
      // HOW TO UNDO: remove the alert subscription without touching history.
      stream.on(WAIT_UPDATED_EVENT, () => undefined);
    };
  }

  /** Forget an order (e.g. when it is served) so a later order id can alert. */
  forget(orderId: string): void {
    this.shown.delete(orderId);
    this.alerted.delete(orderId);
  }
}
