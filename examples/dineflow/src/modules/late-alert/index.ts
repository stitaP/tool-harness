// US0449: Late order alert and customer reason update — public entry point.
//
// Wires the late-order detection service (alert.ts) to the customer reason
// update (customer-update.ts): every wait.updated recalculation is compared
// with the ready time first shown to the customer; when the order will be
// late by more than five minutes the waiter and head chef get an order.late
// alert and the customer screen receives the new range with a reason.

import { createSSEManager, type SSEManager } from '../events.ts';
import {
  ALERT_ROLES,
  LATE_EVENT,
  LATE_THRESHOLD_MIN,
  LateAlertService,
  evaluateLateOrder,
  type LateAlert,
} from './alert.ts';
import {
  CUSTOMER_LATE_EVENT,
  CustomerUpdateService,
  DELAY_REASONS,
  buildCustomerUpdate,
  isDelayReason,
  type CustomerLateUpdate,
  type DelayReason,
} from './customer-update.ts';

export {
  ALERT_ROLES,
  CUSTOMER_LATE_EVENT,
  DELAY_REASONS,
  LATE_EVENT,
  LATE_THRESHOLD_MIN,
  LateAlertService,
  CustomerUpdateService,
  buildCustomerUpdate,
  evaluateLateOrder,
  isDelayReason,
};
export type { LateAlert, CustomerLateUpdate, DelayReason };

export interface LateAlertModuleOptions {
  sse?: SSEManager;
}

/**
 * Create the wired late-alert module: one SSE manager shared by the alert
 * service (waiter/head chef) and the customer update service.
 */
export function createLateAlertModule(opts: LateAlertModuleOptions = {}) {
  const sse = opts.sse ?? createSSEManager();
  const alerts = new LateAlertService({ sse });
  const customerUpdates = new CustomerUpdateService({ sse });
  return { sse, alerts, customerUpdates };
}
