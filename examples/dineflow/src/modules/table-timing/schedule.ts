// US04113: table order timing — course sequencing, hold and final-fire logic
// (epic MF041 / E2). Spec line 84: "Items of one table are timed to finish
// together (a starter is fired first, mains are held so that the table's mains
// are ready together)."
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/orders.ts (US0411): OrderItem / OrderItemInput /
//     normalizeItems — the table order items are the same normalized items the
//     cashier captured.
//   - src/modules/kot.ts (US0413): Kot / KotLineItem — the timing plan is
//     attached to the KOT line items, not duplicated.
//
// TODO_OWNER: per-item course mapping (which menu item is a starter, which is
// a main) and per-item prep minutes — asked on ticket US04113. Until the owner
// answers, a course can be given per item (course: 'starter' | 'main') and
// prep minutes default to DEFAULT_PREP_MINUTES; the togetherness window
// defaults to DEFAULT_TOGETHERNESS_WINDOW_MINUTES.

import { normalizeItems } from '../orders.ts';
import type { OrderItem, OrderItemInput } from '../orders.ts';

// ---------------------------------------------------------------------------
// Courses and timing inputs.
// ---------------------------------------------------------------------------

/** Course of a table order item. */
export type CourseKind = 'starter' | 'main' | 'other';

export const COURSE_KINDS: CourseKind[] = ['starter', 'main', 'other'];

export function isCourseKind(value: unknown): value is CourseKind {
  return value === 'starter' || value === 'main' || value === 'other';
}

/** A table order item with its course and kitchen prep time. */
export interface TimingItemInput extends OrderItemInput {
  course?: CourseKind;
  /** Kitchen prep minutes for one unit of this item. */
  prepMinutes?: number;
}

// ---------------------------------------------------------------------------
// Defaults (TODO_OWNER placeholders — see header).
// ---------------------------------------------------------------------------

/** Default prep minutes when the owner has not given per-item prep times. */
export const DEFAULT_PREP_MINUTES = 15;

/**
 * Togetherness window in minutes: mains are held so that all mains of the
 * table are ready together within this window.
 * TODO_OWNER: the real togetherness window for family dining — asked on
 * ticket US04113.
 */
export const DEFAULT_TOGETHERNESS_WINDOW_MINUTES = 5;

/** Starters are fired this many minutes before the mains' target ready time. */
export const STARTER_LEAD_MINUTES = 10;

// ---------------------------------------------------------------------------
// Timing plan.
// ---------------------------------------------------------------------------

/** One line of the timing plan: when the kitchen fires / holds the item. */
export interface TimingLine {
  itemId: string;
  name: string;
  quantity: number;
  course: CourseKind;
  prepMinutes: number;
  /** ISO timestamp the kitchen fires (starts cooking) this line. */
  fireAt: string;
  /** ISO timestamp the line is expected to be ready. */
  readyAt: string;
  /**
   * 'fire' = fire immediately at fireAt (starters fire first);
   * 'hold' = hold back and fire later so the course finishes together
   * (mains are held for the final firing).
   */
  action: 'fire' | 'hold';
  /** For held lines: the shared target ready time of the held course. */
  holdUntil?: string;
}

/** The timing plan of one table order. */
export interface TimingPlan {
  tableId: string;
  orderId?: string;
  lines: TimingLine[];
  /** ISO timestamp all mains of the table are targeted to be ready together. */
  mainsTargetReadyAt: string | null;
  /** Togetherness window (minutes) the plan was built with. */
  togethernessWindowMinutes: number;
  createdAt: string;
}

export interface PlanTimingOptions {
  tableId?: string;
  orderId?: string;
  /** Togetherness window in minutes (default DEFAULT_TOGETHERNESS_WINDOW_MINUTES). */
  togethernessWindowMinutes?: number;
  /** Clock, injectable for tests. */
  now?: () => Date;
  /** Per-item course map (itemId -> course) when items carry no course. */
  courseByItem?: Record<string, CourseKind>;
  /** Per-item prep minutes map (itemId -> minutes). */
  prepMinutesByItem?: Record<string, number>;
}

function minutes(ms: number): number {
  return Math.round(ms / 60000);
}

function addMinutes(iso: string, mins: number): string {
  return new Date(new Date(iso).getTime() + mins * 60000).toISOString();
}

// ---------------------------------------------------------------------------
// Course sequencing rules (step 1) and hold / final-fire logic (step 2).
// ---------------------------------------------------------------------------

/**
 * Build the timing plan for one table order.
 *
 * Rules (spec line 84):
 *   1. Starters are fired first: every starter line gets action 'fire' and a
 *      fireAt at least STARTER_LEAD_MINUTES before the mains' target ready
 *      time, so starters are on the table before the mains.
 *   2. Mains are held for togetherness: all main lines share one target
 *      ready time (the latest main's ready time, i.e. now + the longest main
 *      prep) and each main is held (action 'hold') until that shared target,
 *      so the table's mains are ready together within the togetherness
 *      window.
 *   3. Items that are neither starter nor main ('other', e.g. drinks/dessert)
 *      fire immediately like starters.
 *
 * The plan is recalculated from scratch on every call, so a changed order
 * (added/removed items) produces a new coordinated plan (acceptance: timing
 * recalculates when the order changes).
 */
export function planTableTiming(items: TimingItemInput[] | undefined | null, opts: PlanTimingOptions = {}): TimingPlan {
  const normalized: OrderItem[] = normalizeItems(items as OrderItemInput[] | undefined | null);
  if (!normalized.length) throw new Error('the timing plan needs at least one item');

  const now = (opts.now ?? (() => new Date()))().toISOString();
  const windowMinutes = opts.togethernessWindowMinutes ?? DEFAULT_TOGETHERNESS_WINDOW_MINUTES;
  if (!Number.isFinite(windowMinutes) || windowMinutes < 0) {
    throw new Error('togethernessWindowMinutes must be a non-negative number');
  }
  const tableId = opts.tableId ?? 'counter';

  // Course + prep per line (explicit per-item values win over the maps).
  const lines: TimingLine[] = normalized.map((i) => {
    const raw = (items ?? []).find((r) => typeof r === 'object' && r !== null && r.itemId === i.itemId) as TimingItemInput | undefined;
    const course: CourseKind = raw?.course ?? opts.courseByItem?.[i.itemId] ?? 'other';
    if (!isCourseKind(course)) throw new Error(`item ${i.itemId}: unknown course ${String(course)}`);
    const prepMinutes = raw?.prepMinutes ?? opts.prepMinutesByItem?.[i.itemId] ?? DEFAULT_PREP_MINUTES;
    if (!Number.isFinite(prepMinutes) || prepMinutes < 0) {
      throw new Error(`item ${i.itemId}: prepMinutes must be a non-negative number`);
    }
    return {
      itemId: i.itemId,
      name: i.name,
      quantity: i.quantity,
      course,
      prepMinutes,
      fireAt: now,
      readyAt: addMinutes(now, prepMinutes),
      action: 'fire' as const,
    };
  });

  const mains = lines.filter((l) => l.course === 'main');
  const starters = lines.filter((l) => l.course === 'starter');

  // Shared target ready time for the mains: the slowest main defines it, so
  // every main can be ready together at that moment. The target is pushed
  // STARTER_LEAD_MINUTES past the slowest main's own ready time so that the
  // slowest main still fires strictly after the starters (starters fire
  // first, mains are held for the final firing).
  let mainsTargetReadyAt: string | null = null;
  if (mains.length) {
    const latest = mains.reduce((a, b) => (a.readyAt >= b.readyAt ? a : b));
    mainsTargetReadyAt = addMinutes(latest.readyAt, STARTER_LEAD_MINUTES);
  }

  for (const line of lines) {
    if (line.course === 'main' && mainsTargetReadyAt) {
      // Hold the main for the final firing: it is fired so that it finishes
      // exactly at the shared target, i.e. held until target - prep.
      line.action = 'hold';
      line.holdUntil = mainsTargetReadyAt;
      line.fireAt = addMinutes(mainsTargetReadyAt, -line.prepMinutes);
      line.readyAt = mainsTargetReadyAt;
    } else {
      // Starters (and other items) fire first, ahead of the mains target.
      line.action = 'fire';
      if (mainsTargetReadyAt) {
        const latestStarterFire = addMinutes(mainsTargetReadyAt, -STARTER_LEAD_MINUTES);
        if (line.fireAt > latestStarterFire) line.fireAt = latestStarterFire;
        line.readyAt = addMinutes(line.fireAt, line.prepMinutes);
      }    }
  }

  // Togetherness check: all mains share one readyAt, so they finish together
  // within the window by construction; expose the window on the plan.
  void minutes(0); // (window is expressed in minutes on the plan itself)

  return {
    tableId,
    ...(opts.orderId ? { orderId: opts.orderId } : {}),
    lines,
    mainsTargetReadyAt,
    togethernessWindowMinutes: windowMinutes,
    createdAt: now,
  };
}

/**
 * Recalculate the timing plan when the table order changes (items added,
 * removed or edited). Pure function of the current items: same items -> same
 * plan shape, changed items -> new coordinated times.
 */
export function recalculateTiming(
  items: TimingItemInput[] | undefined | null,
  opts: PlanTimingOptions = {},
): TimingPlan {
  return planTableTiming(items, opts);
}

/** True when every main of the plan shares one ready time (togetherness). */
export function mainsFinishTogether(plan: TimingPlan): boolean {
  const mains = plan.lines.filter((l) => l.course === 'main');
  if (!mains.length) return true;
  return mains.every((l) => l.readyAt === mains[0].readyAt);
}

/** True when every starter fires strictly before every main fires. */
export function startersFireBeforeMains(plan: TimingPlan): boolean {
  const starters = plan.lines.filter((l) => l.course === 'starter');
  const mains = plan.lines.filter((l) => l.course === 'main');
  if (!starters.length || !mains.length) return true;
  const lastStarterFire = starters.reduce((a, b) => (a.fireAt >= b.fireAt ? a : b)).fireAt;
  return mains.every((m) => m.fireAt > lastStarterFire);
}
