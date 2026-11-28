// US04212: Cook queue simulation — derive each dish's start and ready times
// over every active cook's queue (epic MF042 "Kitchen allotment and
// operations").
// Plain TypeScript module in src/modules/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 93: "A queue simulation over every cook's queue gives each dish's
//            start and ready time; it is recalculated on every change (new
//            order, start, done, reassignment, a cook on break)."
//   line 82: batching — dishes already cooking that can be batched (two
//            butter naans together).
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kitchenQueue.ts (US0422): CookQueueState, QueuedDish,
//     queueForCook — the live queues this simulation runs over.
//   - src/modules/kitchen.ts (US0421): KitchenConfig, prepMinutesFor — the
//     owner-supplied standard prep time per dish.
//   - src/modules/kitchenWorkflow.ts (US0425): standardPrepMinutes — the
//     standard prep time (test override or configured value).
//
// Simulation algorithm (deterministic, per cook, in queue order):
//   For each cook, walk the queue in order. A dish's startTime is
//   max(cookAvailableTime, now) — a dish cannot start before the cook is
//   free and before "now". readyTime = startTime + prepMinutes. The cook's
//   available time then becomes readyTime (sequential cooking, one dish at
//   a time per cook).
//   Batching (spec line 82): when the next queued dish is at the same
//   station as the dish just scheduled and its prep time is within
//   BATCH_PREP_WINDOW_MINUTES of it, it starts at the same time (batched
//   together, e.g. two butter naans) and does not push the cook's available
//   time past the later ready time.
//   Dishes already cooking keep their recorded startedAt as startTime and
//   their readyTime is startedAt + prepMinutes; done dishes keep doneAt.

import type { KitchenConfig } from '../kitchen.ts';
import { prepMinutesFor } from '../kitchen.ts';
import type { CookQueueState, QueuedDish } from '../kitchenQueue.ts';
import { queueForCook } from '../kitchenQueue.ts';
import type { KitchenWorkflowState } from '../kitchenWorkflow.ts';
import { standardPrepMinutes } from '../kitchenWorkflow.ts';

/** Two dishes at the same station within this window start together. */
export const BATCH_PREP_WINDOW_MINUTES = 2;

// ---------------------------------------------------------------------------
// Simulation model.
// ---------------------------------------------------------------------------

/** One dish's simulated timing. */
export interface DishSimulation {
  dishId: string;
  kotId: string;
  cookId: string;
  stationId: string;
  status: QueuedDish['status'];
  prepMinutes: number;
  /** Epoch ms the dish starts (or started) cooking. */
  startMs: number;
  /** Epoch ms the dish is (or was) ready. */
  readyMs: number;
  /** True when batched with the previous dish (same start time). */
  batched: boolean;
}

/** One cook's simulated queue. */
export interface CookSimulation {
  cookId: string;
  dishes: DishSimulation[];
  /** Epoch ms the cook is free for the next dish. */
  availableAtMs: number;
}

/** The full simulation result: every cook's queue with start/ready times. */
export interface SimulationResult {
  schemaVersion: number;
  kind: string;
  /** Epoch ms the simulation was anchored at. */
  nowMs: number;
  cooks: CookSimulation[];
  /** dishId -> simulated timing, across all cooks. */
  byDish: Record<string, DishSimulation>;
}

export const KITCHEN_QUEUE_SIM_STATE_KIND = 'kitchen-queue-sim';
export const KITCHEN_QUEUE_SIM_SCHEMA_VERSION = 1;

/** Prep minutes for a queued dish: workflow standard time when a workflow
 *  state is given, else the configured value, else the dish's own value. */
function prepFor(
  dish: QueuedDish,
  config?: KitchenConfig,
  workflow?: KitchenWorkflowState,
): number {
  if (workflow) return standardPrepMinutes(workflow, dish, config);
  if (config) {
    const configured = prepMinutesFor(config, dish.stationId, dish.itemId);
    if (configured !== undefined) return configured;
  }
  return dish.prepMinutes;
}

/**
 * Simulate one cook's queue. Dishes are walked in queue order; each starts
 * when the cook is free (or now, whichever is later), except dishes already
 * cooking (recorded startedAt) or done (recorded doneAt). Same-station
 * dishes within BATCH_PREP_WINDOW_MINUTES of the previous dish start
 * together (batched).
 */
export function simulateCookQueue(
  queueState: CookQueueState,
  cookId: string,
  options: {
    config?: KitchenConfig;
    workflow?: KitchenWorkflowState;
    nowMs?: number;
  } = {},
): CookSimulation {
  const nowMs = options.nowMs ?? Date.now();
  const queue = queueForCook(queueState, cookId);
  const dishes: DishSimulation[] = [];
  let availableAtMs = nowMs;
  let prev: DishSimulation | undefined;

  for (const dish of queue?.dishes ?? []) {
    const prepMinutes = prepFor(dish, options.config, options.workflow);
    let startMs: number;
    let readyMs: number;
    let batched = false;

    if (dish.status === 'cooking' && dish.startedAt) {
      startMs = Date.parse(dish.startedAt);
      readyMs = startMs + prepMinutes * 60_000;
    } else if (dish.status === 'done') {
      startMs = dish.startedAt ? Date.parse(dish.startedAt) : nowMs;
      readyMs = dish.doneAt ? Date.parse(dish.doneAt) : startMs + prepMinutes * 60_000;
    } else {
      const earliest = Math.max(availableAtMs, nowMs);
      if (
        prev !== undefined &&
        prev.status === 'queued' &&
        dish.stationId === prev.stationId &&
        Math.abs(prepMinutes - prev.prepMinutes) <= BATCH_PREP_WINDOW_MINUTES
      ) {
        // Batched with the previous dish: same start, no extra wait.
        startMs = prev.startMs;
        readyMs = startMs + prepMinutes * 60_000;
        batched = true;
      } else {
        startMs = earliest;
        readyMs = startMs + prepMinutes * 60_000;
      }
    }

    const sim: DishSimulation = {
      dishId: dish.dishId,
      kotId: dish.kotId,
      cookId,
      stationId: dish.stationId,
      status: dish.status,
      prepMinutes,
      startMs,
      readyMs,
      batched,
    };
    dishes.push(sim);
    availableAtMs = Math.max(availableAtMs, readyMs);
    prev = sim;
  }

  return { cookId, dishes, availableAtMs };
}

/**
 * Run the simulation over every cook's queue in the state (spec line 93:
 * "over every cook's queue"). Returns per-cook simulations plus a dishId ->
 * timing index. Pure function of the queue state and nowMs.
 */
export function simulateAllCooks(
  queueState: CookQueueState,
  options: {
    config?: KitchenConfig;
    workflow?: KitchenWorkflowState;
    nowMs?: number;
  } = {},
): SimulationResult {
  const nowMs = options.nowMs ?? Date.now();
  const cooks = Object.keys(queueState.queues).map((cookId) =>
    simulateCookQueue(queueState, cookId, { ...options, nowMs }),
  );
  const byDish: Record<string, DishSimulation> = {};
  for (const cook of cooks) {
    for (const dish of cook.dishes) byDish[dish.dishId] = dish;
  }
  return {
    schemaVersion: KITCHEN_QUEUE_SIM_SCHEMA_VERSION,
    kind: KITCHEN_QUEUE_SIM_STATE_KIND,
    nowMs,
    cooks,
    byDish,
  };
}
