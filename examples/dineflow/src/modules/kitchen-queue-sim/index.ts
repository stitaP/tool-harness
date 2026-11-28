// US04212: Cook queue simulation and recalculation service (epic MF042
// "Kitchen allotment and operations").
//
// Public entry point for src/modules/kitchen-queue-sim/: re-exports the
// simulation model (simulate.ts) and the recalculation service
// (recalculate.ts).

export {
  BATCH_PREP_WINDOW_MINUTES,
  KITCHEN_QUEUE_SIM_SCHEMA_VERSION,
  KITCHEN_QUEUE_SIM_STATE_KIND,
  simulateAllCooks,
  simulateCookQueue,
} from './simulate.ts';
export type {
  CookSimulation,
  DishSimulation,
  SimulationResult,
} from './simulate.ts';

export {
  QUEUE_SIM_SSE_EVENT,
  createQueueSimService,
} from './recalculate.ts';
export type {
  QueueChange,
  QueueChangeKind,
  QueueSimService,
  RecalculateOptions,
} from './recalculate.ts';
