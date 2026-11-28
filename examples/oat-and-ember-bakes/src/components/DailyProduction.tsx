/**
 * US01515: daily production packaging and fulfilment facts.
 *
 * Plain TypeScript module (the project has no UI framework, so no JSX).
 * The logic lives in src/lib/dailyProduction.ts and is re-exported here.
 */

export {
  PRODUCTION_DAILY_TARGET,
  PRODUCTION_TARGET_PER_SKU,
  PRODUCTION_APPROVED_SKU_COUNT,
  DEFAULT_DAILY_PRODUCTION_TARGET,
  dailyTargetTotal,
  perSkuTargetTotal,
  variance,
  recordFor,
  isFulfilled,
  createDailyProductionState,
  type DailyProductionTarget,
  type DailyProductionRecord,
  type DailyProductionState,
} from "../lib/dailyProduction.ts";
