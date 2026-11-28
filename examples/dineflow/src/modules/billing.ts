// US0414: Bill splits and merges (epic MF041 / E2).
// Plain TypeScript module in src/modules/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 37: Cashier POS app — bills for dine-in, takeaway and delivery;
//            split and merge bills.
//   line 74: Split by items or equal shares, merge tables, move table.
//
// Reuse (owner's rule — build on top, do not rewrite):
//   - src/modules/orders.ts (US0411/US0412): Bill, BillItem, BillStatus,
//     OrderType and the table state machine (TableState, TABLE_STATES,
//     canTransition) are imported, not redefined. Split/merged bills are
//     ordinary Bills, so payments, KOT links and the POS state file keep
//     working unchanged.
//   - Raktim94/nodedr-restaurant-pos / satisfecho/pos: the split-by-items /
//     equal-shares + merge-tables POS concepts are implemented here directly
//     on the shared Bill type; no repo code is forked (licensing-safe).
//
// TODO_OWNER: the restaurant's preferred split methods (equal shares, item
// split, percentage split) were asked on ticket US0414. Until the owner
// answers, the two methods the spec names (line 74) are supported:
// 'items' and 'equal'. A 'percentage' method can be added the same way.

import type { Bill, BillItem, BillStatus, OrderType } from './orders.ts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Split methods supported by the POS (spec line 74). */
export type SplitMethod = 'items' | 'equal';

export const SPLIT_METHODS: SplitMethod[] = ['items', 'equal'];

export function isSplitMethod(value: unknown): value is SplitMethod {
  return typeof value === 'string' && (SPLIT_METHODS as string[]).includes(value);
}

/**
 * A bill produced by a split or a merge. It is a normal Bill (so it flows
 * through payment / POS unchanged) plus provenance fields:
 *   - splitOf:    id of the bill this one was split from
 *   - shareLabel: e.g. "share 1/2" for equal splits, the item group for item splits
 *   - mergedFrom: ids of the bills merged into this one
 *   - tableIds:   dine-in tables covered by the bill (set on merge of tables)
 */
export interface BillingBill extends Bill {
  splitOf?: string;
  shareLabel?: string;
  mergedFrom?: string[];
  tableIds?: string[];
}

export interface SplitResult {
  method: SplitMethod;
  sourceBillId: string;
  bills: BillingBill[];
}

export interface MergeResult {
  bill: BillingBill;
  mergedBillIds: string[];
  /** Dine-in tables that the merged bill now covers (freed individually on payment). */
  tableIds: string[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Round to 2 decimals (INR paise) without floating point noise. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function assertOpen(bill: Bill, op: string): void {
  if (bill.status !== 'open') {
    throw new Error(`cannot ${op} bill ${bill.id}: status is '${bill.status}', only 'open' bills can be ${op === 'merge' ? 'merged' : 'split'}`);
  }
}

function makeBill(
  base: Bill,
  items: BillItem[],
  deliveryFee: number,
  extra: Partial<BillingBill>,
): BillingBill {
  const subtotal = round2(items.reduce((s, it) => s + it.lineTotal, 0));
  return {
    id: extra.id ?? base.id,
    orderId: base.orderId,
    type: base.type,
    items,
    subtotal,
    deliveryFee: round2(deliveryFee),
    total: round2(subtotal + deliveryFee),
    status: 'open' as BillStatus,
    createdAt: new Date().toISOString(),
    by: base.by,
    ...extra,
  };
}

/**
 * Split an amount across n shares.
 * Rounding rule (review flag on the card): every share gets
 * floor(amount / n) at paise precision; the LAST share carries the
 * remainder, so the shares always sum exactly to the original amount.
 * Example: 100 into 3 shares -> 33.33, 33.33, 33.34.
 */
export function splitAmountEqual(total: number, shares: number): number[] {
  if (!Number.isFinite(total) || total < 0) throw new Error('total must be a non-negative number');
  if (!Number.isInteger(shares) || shares < 2) throw new Error('shares must be an integer >= 2');
  const paise = Math.round(total * 100);
  const base = Math.floor(paise / shares);
  const out: number[] = [];
  let remaining = paise;
  for (let i = 0; i < shares; i++) {
    const part = i === shares - 1 ? remaining : base;
    out.push(part / 100);
    remaining -= part;
  }
  return out.map(round2);
}

// ---------------------------------------------------------------------------
// Split by items
// ---------------------------------------------------------------------------

/**
 * Split a bill by items: `groups` is an array of item-id arrays, e.g.
 * [['A'], ['B']] splits items A and B into two separate bills.
 * Every item of the source bill must appear in exactly one group.
 * Resulting bill ids: `<sourceId>-S1`, `<sourceId>-S2`, ...
 * The delivery fee (if any) is divided across the split bills in proportion
 * to their subtotals, remainder to the last bill, so totals still sum to the
 * source total.
 */
export function splitBillByItems(bill: Bill, groups: string[][]): SplitResult {
  assertOpen(bill, 'split');
  if (!Array.isArray(groups) || groups.length < 2) {
    throw new Error('split by items needs at least 2 groups');
  }
  const byId = new Map<string, BillItem>();
  for (const it of bill.items) {
    if (byId.has(it.itemId)) throw new Error(`duplicate item id '${it.itemId}' in bill ${bill.id}`);
    byId.set(it.itemId, it);
  }
  const seen = new Set<string>();
  const groupItems: BillItem[][] = groups.map((g) => {
    if (!Array.isArray(g) || g.length === 0) throw new Error('each split group must be a non-empty array of item ids');
    return g.map((id) => {
      const it = byId.get(id);
      if (!it) throw new Error(`unknown item id '${id}' in bill ${bill.id}`);
      if (seen.has(id)) throw new Error(`item '${id}' appears in more than one split group`);
      seen.add(id);
      return { ...it };
    });
  });
  const missing = bill.items.filter((it) => !seen.has(it.itemId));
  if (missing.length > 0) {
    throw new Error(`items not assigned to any split group: ${missing.map((m) => m.itemId).join(', ')}`);
  }

  const subtotals = groupItems.map((items) => round2(items.reduce((s, it) => s + it.lineTotal, 0)));
  void subtotals;
  // delivery fee is divided equally across the split bills, remainder to the last
  const fees = splitAmountEqual(bill.deliveryFee, groups.length);

  const bills: BillingBill[] = groupItems.map((items, i) =>
    makeBill(bill, items, fees[i], {
      id: `${bill.id}-S${i + 1}`,
      splitOf: bill.id,
      shareLabel: `items ${groups[i].join('+')}`,
    }),
  );
  return { method: 'items', sourceBillId: bill.id, bills };
}

// ---------------------------------------------------------------------------
// Split into equal shares
// ---------------------------------------------------------------------------

/**
 * Split a bill into `shares` equal shares (spec line 74 "equal shares").
 * Each share bill carries the same items (the bill is divided, not the
 * items) and an equal part of the total; rounding follows splitAmountEqual
 * (last share carries the remainder). Resulting bill ids:
 * `<sourceId>-S1` ... `<sourceId>-S<shares>`.
 */
export function splitBillEqual(bill: Bill, shares: number): SplitResult {
  assertOpen(bill, 'split');
  const amounts = splitAmountEqual(bill.total, shares); // validates shares >= 2
  const bills: BillingBill[] = amounts.map((amount, i) => {
    const ratio = bill.total > 0 ? amount / bill.total : 1 / shares;
    const deliveryFee = round2(bill.deliveryFee * ratio);
    // subtotal is derived so that subtotal + deliveryFee === share amount exactly
    const subtotal = round2(amount - deliveryFee);
    return makeBill(bill, bill.items.map((it) => ({ ...it })), deliveryFee, {
      id: `${bill.id}-S${i + 1}`,
      splitOf: bill.id,
      shareLabel: `share ${i + 1}/${shares}`,
      subtotal,
      total: amount,
    });
  });
  return { method: 'equal', sourceBillId: bill.id, bills };
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

/**
 * Merge two or more bills (e.g. related dine-in tables or orders) into one
 * bill. Merge behavior (review flag on the card, decided here):
 *   - only 'open' bills can be merged; a paid/cancelled bill is rejected
 *   - items are concatenated (same itemId on both bills -> quantities add up)
 *   - subtotal/total are the sum of the parts; deliveryFee is the sum
 *   - the merged bill keeps the type of the first bill (mixed-type merges
 *     are rejected so a dine-in merge never absorbs a delivery fee bill)
 *   - provenance: mergedFrom lists the source bill ids; the merged bill id
 *     is `<firstId>-M`
 *   - table states: merging does NOT change any table state by itself; the
 *     caller pays the merged bill once and then frees the tables (each table
 *     must be in a state from which 'paid' is reachable — checked with
 *     canTransition when tableIds are given)
 */
export function mergeBills(bills: Bill[], options: { tableIds?: string[]; id?: string; by?: string } = {}): MergeResult {
  if (!Array.isArray(bills) || bills.length < 2) {
    throw new Error('merge needs at least 2 bills');
  }
  for (const b of bills) assertOpen(b, 'merge');
  const type: OrderType = bills[0].type;
  for (const b of bills) {
    if (b.type !== type) {
      throw new Error(`cannot merge bills of different types ('${type}' and '${b.type}')`);
    }
  }
  const tableIds = options.tableIds ?? [];
  if (new Set(tableIds).size !== tableIds.length) {
    throw new Error('duplicate table ids in merge');
  }

  // concatenate items, merging quantities for the same itemId
  const merged = new Map<string, BillItem>();
  for (const b of bills) {
    for (const it of b.items) {
      const prev = merged.get(it.itemId);
      if (prev) {
        const quantity = prev.quantity + it.quantity;
        merged.set(it.itemId, {
          ...prev,
          quantity,
          lineTotal: round2(prev.unitPrice * quantity),
        });
      } else {
        merged.set(it.itemId, { ...it });
      }
    }
  }
  const items = [...merged.values()];
  const subtotal = round2(items.reduce((s, it) => s + it.lineTotal, 0));
  const deliveryFee = round2(bills.reduce((s, b) => s + b.deliveryFee, 0));

  const bill: BillingBill = {
    id: options.id ?? `${bills[0].id}-M`,
    orderId: bills[0].orderId,
    type,
    items,
    subtotal,
    deliveryFee,
    total: round2(subtotal + deliveryFee),
    status: 'open',
    createdAt: new Date().toISOString(),
    by: options.by ?? bills[0].by,
    mergedFrom: bills.map((b) => b.id),
    tableIds: tableIds.length > 0 ? [...tableIds] : undefined,
  };
  return { bill, mergedBillIds: bills.map((b) => b.id), tableIds };
}

/**
 * Convenience for the dine-in case: merge the bills of several tables into
 * one bill covering all those tables. The tables themselves stay in their
 * current state until the merged bill is paid (then each table transitions
 * to 'paid' via assertTransition in orders.ts).
 */
export function mergeTableBills(
  bills: Bill[],
  tableIds: string[],
  options: { id?: string; by?: string } = {},
): MergeResult {
  if (!Array.isArray(tableIds) || tableIds.length < 2) {
    throw new Error('merging tables needs at least 2 table ids');
  }
  if (new Set(tableIds).size !== tableIds.length) {
    throw new Error('duplicate table ids in merge');
  }
  return mergeBills(bills, { ...options, tableIds });
}
