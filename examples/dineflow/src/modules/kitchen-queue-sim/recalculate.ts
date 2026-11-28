// US04212: Recalculation service — rerun the queue simulation whenever the
// queue changes and publish the updated estimates over SSE (epic MF042).
// Plain TypeScript module in src/modules/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 93: the queue simulation "is recalculated on every change (new
//            order, start, done, reassignment, a cook on break)".
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kitchen-queue-sim/simulate.ts (this card): simulateAllCooks.
//   - src/modules/events.ts (US0403): SSEManager / createSSEManager — the
//     live-update channel the recalculated estimates are published on.
//
// Trigger mechanism: an explicit recalculate() call after any queue mutation
// (addDishToQueue / removeDishFromQueue / startDish / markDishDone /
// reassignDish / break). The service keeps the latest result and notifies
// subscribers; publishEstimates() pushes the result to the SSE channel as a
// "queue-sim" event (EventSource consumers, MDN reference on the card).

import type { KitchenConfig } from '../kitchen.ts';
import type { CookQueueState } from '../kitchenQueue.ts';
import type { KitchenWorkflowState } from '../kitchenWorkflow.ts';
import type { SimulationResult } from './simulate.ts';
import { simulateAllCooks } from './simulate.ts';
import type { SSEManager } from '../events.ts';

/** Queue-change kinds that trigger a recalculation (spec line 93). */
export type QueueChangeKind =
  | 'new-order'
  | 'start'
  | 'done'
  | 'reassignment'
  | 'break'
  | 'resume'
  | 'shift-end';

export interface QueueChange {
  kind: QueueChangeKind;
  /** Cook whose queue changed, when the change is cook-specific. */
  cookId?: string;
  /** Dish concerned, when the change is dish-specific. */
  dishId?: string;
  at?: string;
}

export interface RecalculateOptions {
  config?: KitchenConfig;
  workflow?: KitchenWorkflowState;
  nowMs?: number;
}

export interface QueueSimService {
  /** The latest simulation result (undefined until the first run). */
  latest(): SimulationResult | undefined;
  /** Number of recalculations performed. */
  recalculationCount(): number;
  /** Recalculate now and return the new result. */
  recalculate(change?: QueueChange, options?: RecalculateOptions): SimulationResult;
  /** Recalculate and publish the estimates over the SSE channel. */
  publishEstimates(sse: SSEManager, change?: QueueChange, options?: RecalculateOptions): SimulationResult;
  /** Subscribe to recalculations; returns an unsubscribe function. */
  onRecalculate(listener: (result: SimulationResult, change?: QueueChange) => void): () => void;
}

export const QUEUE_SIM_SSE_EVENT = 'queue-sim';

/** Create the recalculation service bound to a queue state. */
export function createQueueSimService(queueState: CookQueueState): QueueSimService {
  let latestResult: SimulationResult | undefined;
  let count = 0;
  const listeners: Array<(result: SimulationResult, change?: QueueChange) => void> = [];

  function recalculate(change?: QueueChange, options: RecalculateOptions = {}): SimulationResult {
    const result = simulateAllCooks(queueState, options);
    latestResult = result;
    count += 1;
    for (const listener of [...listeners]) listener(result, change);
    return result;
  }

  return {
    latest: () => latestResult,
    recalculationCount: () => count,
    recalculate,
    publishEstimates(sse, change, options) {
      const result = recalculate(change, options);
      sse.publishJson(QUEUE_SIM_SSE_EVENT, result);
      return result;
    },
    onRecalculate(listener) {
      listeners.push(listener);
      return () => {
        const i = listeners.indexOf(listener);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
  };
}
