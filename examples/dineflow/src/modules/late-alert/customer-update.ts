// US0449: Customer reason update — when an order goes late (order.late from
// alert.ts), the customer screen shows the new ready range together with a
// reason picked by the head chef.
//
// DECIDED (goldfish review 2026-11-27): the customer app shows the new range
// with a reason the head chef picks from DELAY_REASONS
// (kitchen busy | item remade | ingredient short | other).
//
// Live event on the SSE channel:
//   order.late.customer { orderId, shownMaxMin, newMaxMin, delayMin, reason, at }

import { createSSEManager, type SSEManager } from '../events.ts';
import { LATE_EVENT, type LateAlert } from './alert.ts';

/** SSE event the customer app subscribes to for the delay reason. */
export const CUSTOMER_LATE_EVENT = 'order.late.customer';

/** Reasons the head chef can pick for a late order (DECIDED). */
export const DELAY_REASONS = ['kitchen busy', 'item remade', 'ingredient short', 'other'] as const;

export type DelayReason = (typeof DELAY_REASONS)[number];

/** Payload sent to the customer screen. */
export interface CustomerLateUpdate {
  orderId: string;
  shownMaxMin: number;
  newMaxMin: number;
  delayMin: number;
  reason: DelayReason;
  at: string;
}

/** Minimal alert stream the customer updater subscribes to. */
export interface LateAlertStream {
  on(event: string, handler: (payload: LateAlert) => void): void;
}

/** True when the string is one of the allowed delay reasons. */
export function isDelayReason(reason: string): reason is DelayReason {
  return (DELAY_REASONS as readonly string[]).includes(reason);
}

/**
 * Step 4 — build the customer screen update: the new ready range plus the
 * reason the head chef picked.
 */
export function buildCustomerUpdate(alert: LateAlert, reason: DelayReason): CustomerLateUpdate {
  if (!isDelayReason(reason)) throw new Error(`unknown delay reason: ${reason}`);
  return {
    orderId: alert.orderId,
    shownMaxMin: alert.shownMaxMin,
    newMaxMin: alert.newMaxMin,
    delayMin: alert.delayMin,
    reason,
    at: alert.at,
  };
}

export interface CustomerUpdateServiceOptions {
  sse?: SSEManager;
  publish?: (event: string, payload: Record<string, unknown>) => void;
}

/**
 * Sends the delay reason to the customer screen. Subscribes to order.late and
 * republishes it as order.late.customer once a reason is set with
 * setReason (the head chef's pick on the waiter/head-chef screen).
 */
export class CustomerUpdateService {
  private readonly publish: (event: string, payload: Record<string, unknown>) => void;
  private readonly reasons = new Map<string, DelayReason>();

  constructor(opts: CustomerUpdateServiceOptions = {}) {
    const sse = opts.sse ?? createSSEManager();
    this.publish = opts.publish ?? ((event, payload) => sse.publishJson(event, payload));
  }

  /** The head chef picks the reason for a late order. */
  setReason(orderId: string, reason: DelayReason): void {
    if (!isDelayReason(reason)) throw new Error(`unknown delay reason: ${reason}`);
    this.reasons.set(orderId, reason);
  }

  /** Step 4 — send the reason to the customer screen for one late alert. */
  sendReason(alert: LateAlert, reason?: DelayReason): CustomerLateUpdate {
    const picked = reason ?? this.reasons.get(alert.orderId) ?? 'other';
    const update = buildCustomerUpdate(alert, picked);
    this.publish(CUSTOMER_LATE_EVENT, update);
    return update;
  }

  /** Subscribe to late alerts; each one is forwarded to the customer screen. */
  subscribe(stream: LateAlertStream): () => void {
    const handler = (alert: LateAlert) => {
      this.sendReason(alert);
    };
    stream.on(LATE_EVENT, handler);
    return () => {
      stream.on(LATE_EVENT, () => undefined);
    };
  }
}
