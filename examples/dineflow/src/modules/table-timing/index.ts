// US04113: table order timing — togetherness workflow (epic MF041 / E2).
// Spec line 84: "Items of one table are timed to finish together (a starter is
// fired first, mains are held so that the table's mains are ready together)."
//
// Public surface of the table-timing module:
//   - schedule.ts: course sequencing rules, hold / final-fire logic, the
//     timing plan (steps 1-2).
//   - kot.ts: attaching the timing plan to the table KOT (step 3).
//   - TableTimingService: the timing summary exposed to the kitchen allotment
//     (step 4) — which table fires what, when, and what is held.
//
// Reuse: src/modules/orders.ts (US0411) and src/modules/kot.ts (US0413) are
// imported, not rewritten.

import { planTableTiming, recalculateTiming } from './schedule.ts';
import { attachTimingToKot, timedKotForOrder } from './kot.ts';
import type { Kot } from '../kot.ts';
import type { PlanTimingOptions, TimingItemInput, TimingPlan } from './schedule.ts';
import type { TimedKot } from './kot.ts';

export * from './schedule.ts';
export * from './kot.ts';

// ---------------------------------------------------------------------------
// Step 4: timing summary exposed to the kitchen allotment.
// ---------------------------------------------------------------------------

/** One row of the kitchen allotment timing summary. */
export interface KitchenAllotmentRow {
  tableId: string;
  orderId?: string;
  itemId: string;
  name: string;
  quantity: number;
  course: string;
  action: 'fire' | 'hold';
  fireAt: string;
  readyAt: string;
  holdUntil?: string;
}

export interface KitchenAllotmentSummary {
  tableId: string;
  orderId?: string;
  mainsTargetReadyAt: string | null;
  togethernessWindowMinutes: number;
  rows: KitchenAllotmentRow[];
  /** Lines to fire now (starters first), in fire order. */
  fireNow: KitchenAllotmentRow[];
  /** Lines held for the final firing (mains held for togetherness). */
  held: KitchenAllotmentRow[];
}

export interface TableTimingServiceOptions extends PlanTimingOptions {
  /** Clock, injectable for tests. */
  now?: () => Date;
}

/**
 * Table timing service: plans table orders and exposes the timing summary to
 * the kitchen allotment. The plan is recalculated whenever the order changes
 * (acceptance: timing recalculates when the order changes).
 */
export class TableTimingService {
  private opts: TableTimingServiceOptions;

  constructor(opts: TableTimingServiceOptions = {}) {
    this.opts = opts;
  }

  /** Plan the timing of a table order (steps 1-2). */
  plan(items: TimingItemInput[] | undefined | null, opts: PlanTimingOptions = {}): TimingPlan {
    return planTableTiming(items, { ...this.opts, ...opts });
  }

  /** Recalculate the plan after the order changed. */
  recalculate(items: TimingItemInput[] | undefined | null, opts: PlanTimingOptions = {}): TimingPlan {
    return recalculateTiming(items, { ...this.opts, ...opts });
  }

  /** Attach the plan to a KOT (step 3). */
  attachToKot(kot: Kot, plan: TimingPlan): TimedKot {
    return attachTimingToKot(kot, plan);
  }

  /** Plan + attach in one step. */
  timedKot(kot: Kot, items: TimingItemInput[] | undefined | null, opts: PlanTimingOptions = {}): TimedKot {
    return timedKotForOrder(kot, items, { ...this.opts, ...opts });
  }

  /**
   * Timing summary for the kitchen allotment (step 4): one row per line with
   * its coordinated fire/hold time, split into "fire now" (starters first)
   * and "held" (mains held for togetherness).
   */
  allotmentSummary(plan: TimingPlan): KitchenAllotmentSummary {
    const rows: KitchenAllotmentRow[] = plan.lines.map((l) => ({
      tableId: plan.tableId,
      ...(plan.orderId ? { orderId: plan.orderId } : {}),
      itemId: l.itemId,
      name: l.name,
      quantity: l.quantity,
      course: l.course,
      action: l.action,
      fireAt: l.fireAt,
      readyAt: l.readyAt,
      ...(l.holdUntil ? { holdUntil: l.holdUntil } : {}),
    }));
    const fireNow = rows.filter((r) => r.action === 'fire').sort((a, b) => (a.fireAt < b.fireAt ? -1 : 1));
    const held = rows.filter((r) => r.action === 'hold').sort((a, b) => (a.fireAt < b.fireAt ? -1 : 1));
    return {
      tableId: plan.tableId,
      ...(plan.orderId ? { orderId: plan.orderId } : {}),
      mainsTargetReadyAt: plan.mainsTargetReadyAt,
      togethernessWindowMinutes: plan.togethernessWindowMinutes,
      rows,
      fireNow,
      held,
    };
  }
}
