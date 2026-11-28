// US04113: attach the table timing plan to the KOT (step 3) — the KOT carries
// the coordinated firing times so the kitchen sees when to fire and when to
// hold (epic MF041 / E2). Spec line 84.
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kot.ts (US0413): Kot / KotLineItem / KotService — the KOT
//     record and its line items are extended with timing fields, not copied.
//   - src/modules/table-timing/schedule.ts (this card): TimingPlan /
//     planTableTiming — the timing plan attached to the KOT.

import type { Kot, KotLineItem } from '../kot.ts';
import {
  planTableTiming,
  type PlanTimingOptions,
  type TimingItemInput,
  type TimingLine,
  type TimingPlan,
} from './schedule.ts';

// ---------------------------------------------------------------------------
// KOT line item with timing (extends the US0413 KotLineItem).
// ---------------------------------------------------------------------------

/** A KOT line item that carries its coordinated firing time. */
export interface TimedKotLineItem extends KotLineItem {
  course: TimingLine['course'];
  prepMinutes: number;
  /** ISO timestamp the kitchen fires this line. */
  fireAt: string;
  /** ISO timestamp the line is expected to be ready. */
  readyAt: string;
  /** 'fire' now (starters first) or 'hold' for the final firing (mains). */
  action: 'fire' | 'hold';
  /** For held lines: the shared target ready time of the held course. */
  holdUntil?: string;
}

/** A KOT that carries the table timing plan. */
export interface TimedKot extends Kot {
  timing: TimingPlan;
  items: TimedKotLineItem[];
}

// ---------------------------------------------------------------------------
// Attach a timing plan to a KOT.
// ---------------------------------------------------------------------------

/**
 * Attach the timing plan to an existing KOT: every KOT line item gets the
 * coordinated fireAt / readyAt / action of the plan, and the KOT carries the
 * whole plan under `timing` (acceptance: KOT reflects coordinated firing
 * times).
 *
 * The KOT's own items are matched to the plan by itemId; plan lines without a
 * matching KOT line are ignored, KOT lines without a plan line keep their
 * original values and fire immediately.
 */
export function attachTimingToKot(kot: Kot, plan: TimingPlan): TimedKot {
  const byItem = new Map<string, TimingLine>();
  for (const line of plan.lines) byItem.set(line.itemId, line);

  const items: TimedKotLineItem[] = kot.items.map((item) => {
    const line = byItem.get(item.itemId);
    if (!line) {
      return {
        ...item,
        course: 'other' as const,
        prepMinutes: 0,
        fireAt: plan.createdAt,
        readyAt: plan.createdAt,
        action: 'fire' as const,
      };
    }
    return {
      ...item,
      course: line.course,
      prepMinutes: line.prepMinutes,
      fireAt: line.fireAt,
      readyAt: line.readyAt,
      action: line.action,
      ...(line.holdUntil ? { holdUntil: line.holdUntil } : {}),
    };
  });

  return { ...kot, items, timing: plan };
}

/**
 * Build the timing plan for a table order and attach it to the KOT in one
 * step: plan the courses, then stamp the coordinated times onto the KOT.
 */
export function timedKotForOrder(
  kot: Kot,
  items: TimingItemInput[] | undefined | null,
  opts: PlanTimingOptions = {},
): TimedKot {
  const plan = planTableTiming(items, { tableId: kot.tableId, orderId: kot.orderId, ...opts });
  return attachTimingToKot(kot, plan);
}
