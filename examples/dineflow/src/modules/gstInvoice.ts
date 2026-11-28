// US0416: GST invoice generation and numbering (epic MF041 / E2).
// Plain TypeScript module in src/modules/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 75: GST invoice with HSN/SAC, CGST/SGST split; invoice numbers per
//            financial year.
//   line 29 / 177: every name, number, GSTIN and FSSAI number in the demo is a
//            placeholder; real ones come only from the owner.
//
// Reuse (owner's rule — build on top, do not rewrite):
//   - oat-and-ember-bakes/src/modules/finance.ts (REUSE FIRST source on the
//     card): the gstIncluded / tax-inclusive daily-summary pattern is adapted
//     here as gstBreakup(); the GST rate is changed to the restaurant
//     service rate of 5% as the card requires.
//   - src/modules/orders.ts (US0412): Bill / BillItem are imported, not
//     redefined — an invoice is generated FROM a Bill.
//   - src/modules/billing.ts (US0414): round2() is imported for paise-exact
//     rounding.
//   - src/modules/roles.ts (US0405): TODO_OWNER / isPlaceholder mark every
//     legal number that the owner has not supplied yet.
//   - Raktim94/nodedr-restaurant-pos (card reference): the invoice-number /
//     sequential-bill concepts are implemented directly on our Bill type; no
//     repo code is forked (licensing-safe).
//
// TODO_OWNER (asked on ticket US0416): real GSTIN, restaurant legal name,
// address, FSSAI licence number and the HSN/SAC code. Until the owner
// supplies them every one of these stays a clearly marked TODO_OWNER
// placeholder (spec lines 29/177/185 — no invented legal numbers).
// TODO_OWNER: place-of-supply rules. This module assumes INTRA-STATE supply
// (restaurant service consumed at the restaurant), so GST splits into
// CGST + SGST. If the owner ever sells inter-state, the split becomes IGST —
// that rule is not defined by the card/spec yet.

import { round2 } from './billing.ts';
import type { Bill, BillItem } from './orders.ts';
import { TODO_OWNER, isPlaceholder } from './roles.ts';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Restaurant service GST rate (spec line 75 / card step 1): 5% total. */
export const RESTAURANT_GST_RATE = 0.05;
export const GST_RATE_PERCENT = 5;

/** HSN/SAC for restaurant services — placeholder until the owner supplies the real code. */
export const DEFAULT_HSN_SAC = `TODO_OWNER: HSN/SAC code for restaurant services`;

/** Place of supply assumed intra-state (see TODO_OWNER note above). */
export const PLACE_OF_SUPPLY = 'intra-state (CGST + SGST)';

/** Restaurant header printed on every invoice. All legal fields are placeholders. */
export interface RestaurantDetails {
  legalName: string;
  address: string;
  gstin: string;
  fssai: string;
  phone: string;
}

export const RESTAURANT_DETAILS: RestaurantDetails = {
  legalName: `TODO_OWNER: restaurant legal name`,
  address: `TODO_OWNER: restaurant address`,
  gstin: `TODO_OWNER: GSTIN`,
  fssai: `TODO_OWNER: FSSAI licence number`,
  phone: `TODO_OWNER: restaurant phone`,
};

/** Invoice id prefix. */
export const INVOICE_ID_PREFIX = 'INV';

/** State file holding the per-financial-year invoice sequence. */
export const GST_INVOICE_STATE_FILE = 'data/gst-invoice-sequence.json';

// ---------------------------------------------------------------------------
// Financial year + numbering
// ---------------------------------------------------------------------------

/**
 * Indian financial year for a date: April 1 – March 31.
 * 2026-11-26 -> "2026-27"; 2027-03-31 -> "2026-27"; 2027-04-01 -> "2027-28".
 */
export function financialYearFor(date: Date | string | number): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) throw new Error(`invalid date for financial year: ${String(date)}`);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth(); // 0-based; April = 3
  const fyStart = month >= 3 ? year : year - 1;
  const fyEnd = fyStart + 1;
  return `${fyStart}-${String(fyEnd).slice(2)}`;
}

/**
 * Invoice number for a financial year and sequence number.
 * Sequence starts at 1 for each financial year (review flag on the card:
 * numbering starts at one; prior outstanding invoices are counted by the
 * ledger, not by the number format).
 *   invoiceNumberFor('2026-27', 1) -> 'INV-2026-27-0001'
 */
export function invoiceNumberFor(financialYear: string, sequence: number): string {
  if (!/^\d{4}-\d{2}$/.test(financialYear)) throw new Error(`invalid financial year: ${financialYear}`);
  if (!Number.isInteger(sequence) || sequence < 1) throw new Error(`sequence must be an integer >= 1, got ${sequence}`);
  return `${INVOICE_ID_PREFIX}-${financialYear}-${String(sequence).padStart(4, '0')}`;
}

// ---------------------------------------------------------------------------
// GST calculation (adapted from oat-and-ember-bakes finance.ts gstIncluded)
// ---------------------------------------------------------------------------

export interface GstBreakup {
  /** Taxable base (subtotal + delivery fee, both GST-able services). */
  taxableAmount: number;
  gstRate: number;
  gstRatePercent: number;
  /** Total GST = taxableAmount * rate, paise-rounded. */
  totalGst: number;
  /** Intra-state split: CGST and SGST each carry half. */
  cgst: number;
  sgst: number;
  /** Grand total = taxableAmount + totalGst. */
  total: number;
}

/**
 * CGST/SGST split for an intra-state restaurant service supply at 5%.
 * Rounding rule: totalGst is rounded to paise; cgst gets half rounded down,
 * sgst carries the remainder, so cgst + sgst === totalGst exactly.
 *   gstBreakup(250) -> { taxableAmount: 250, totalGst: 12.5, cgst: 6.25, sgst: 6.25, total: 262.5 }
 */
export function gstBreakup(taxableAmount: number, rate: number = RESTAURANT_GST_RATE): GstBreakup {
  if (!Number.isFinite(taxableAmount) || taxableAmount < 0) throw new Error('taxableAmount must be a non-negative number');
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) throw new Error('rate must be a fraction in [0, 1]');
  const totalGst = round2(taxableAmount * rate);
  const cgst = round2(Math.floor((totalGst * 100) / 2) / 100);
  const sgst = round2(totalGst - cgst);
  return {
    taxableAmount: round2(taxableAmount),
    gstRate: rate,
    gstRatePercent: rate * 100,
    totalGst,
    cgst,
    sgst,
    total: round2(taxableAmount + totalGst),
  };
}

// ---------------------------------------------------------------------------
// Invoice
// ---------------------------------------------------------------------------

export interface InvoiceLineItem extends BillItem {
  /** HSN/SAC code for the line (placeholder until the owner supplies real codes). */
  hsnSac: string;
}

export interface GstInvoice {
  invoiceNumber: string;
  financialYear: string;
  sequence: number;
  invoiceDate: string;
  restaurant: RestaurantDetails;
  billId?: string;
  orderId?: string;
  type: Bill['type'];
  items: InvoiceLineItem[];
  subtotal: number;
  deliveryFee: number;
  taxableAmount: number;
  gstRatePercent: number;
  hsnSac: string;
  placeOfSupply: string;
  cgst: number;
  sgst: number;
  totalGst: number;
  total: number;
  /** True while any legal header field is still a TODO_OWNER placeholder. */
  hasPlaceholderLegalFields: boolean;
}

export interface GenerateInvoiceInput {
  bill: Bill;
  invoiceNumber: string;
  financialYear: string;
  sequence: number;
  /** Per-line HSN/SAC overrides; defaults to DEFAULT_HSN_SAC placeholder. */
  hsnSacByItem?: Record<string, string>;
  hsnSac?: string;
  restaurant?: RestaurantDetails;
  invoiceDate?: Date | string;
}

/**
 * Build a GST invoice from a Bill (US0412/US0414 Bill type).
 * The taxable base is subtotal + deliveryFee (both are restaurant services).
 */
export function generateInvoice(input: GenerateInvoiceInput): GstInvoice {
  const { bill } = input;
  const restaurant = input.restaurant ?? RESTAURANT_DETAILS;
  const hsnSacDefault = input.hsnSac ?? DEFAULT_HSN_SAC;
  const items: InvoiceLineItem[] = bill.items.map((it) => ({
    ...it,
    hsnSac: input.hsnSacByItem?.[it.itemId] ?? hsnSacDefault,
  }));
  const subtotal = round2(bill.subtotal);
  const deliveryFee = round2(bill.deliveryFee);
  const taxableAmount = round2(subtotal + deliveryFee);
  const gst = gstBreakup(taxableAmount, RESTAURANT_GST_RATE);
  const invoiceDate = input.invoiceDate ?? new Date();
  return {
    invoiceNumber: input.invoiceNumber,
    financialYear: input.financialYear,
    sequence: input.sequence,
    invoiceDate: (invoiceDate instanceof Date ? invoiceDate : new Date(invoiceDate)).toISOString(),
    restaurant,
    billId: bill.id,
    orderId: bill.orderId,
    type: bill.type,
    items,
    subtotal,
    deliveryFee,
    taxableAmount: gst.taxableAmount,
    gstRatePercent: gst.gstRatePercent,
    hsnSac: hsnSacDefault,
    placeOfSupply: PLACE_OF_SUPPLY,
    cgst: gst.cgst,
    sgst: gst.sgst,
    totalGst: gst.totalGst,
    total: gst.total,
    hasPlaceholderLegalFields: [restaurant.legalName, restaurant.address, restaurant.gstin, restaurant.fssai, restaurant.phone, hsnSacDefault].some(isPlaceholder),
  };
}

// ---------------------------------------------------------------------------
// Financial-year sequence ledger (persisted under data/)
// ---------------------------------------------------------------------------

interface SequenceState {
  /** financialYear -> last issued sequence number. */
  years: Record<string, number>;
}

/**
 * Per-financial-year invoice sequence, persisted as JSON
 * ({ "years": { "2026-27": 3 } }). The first invoice of a financial year is
 * sequence 1; the counter only ever moves forward within a year.
 */
export class InvoiceSequence {
  readonly filePath: string;
  private state: SequenceState = { years: {} };
  private loaded = false;

  constructor(filePath: string = GST_INVOICE_STATE_FILE) {
    this.filePath = filePath;
  }

  private async load(): Promise<void> {
    if (this.loaded) return;
    try {
      const { readFile } = await import('node:fs/promises');
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<SequenceState>;
      this.state = { years: parsed.years ?? {} };
    } catch {
      this.state = { years: {} };
    }
    this.loaded = true;
  }

  private async save(): Promise<void> {
    const { mkdir, writeFile } = await import('node:fs/promises');
    const { dirname } = await import('node:path');
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(this.state, null, 2) + '\n', 'utf8');
  }

  /** Last issued sequence for a financial year (0 when none yet). */
  async current(financialYear: string, date?: Date | string | number): Promise<number> {
    await this.load();
    const fy = financialYear ?? financialYearFor(date ?? new Date());
    return this.state.years[fy] ?? 0;
  }

  /**
   * Issue the next invoice number for the financial year of `date`
   * (default: now). First invoice of a financial year -> sequence 1.
   *   await seq.next(new Date('2026-11-26')) -> { financialYear: '2026-27', sequence: 1, invoiceNumber: 'INV-2026-27-0001' }
   */
  async next(date: Date | string | number = new Date()): Promise<{ financialYear: string; sequence: number; invoiceNumber: string }> {
    await this.load();
    const fy = financialYearFor(date);
    const sequence = (this.state.years[fy] ?? 0) + 1;
    this.state.years[fy] = sequence;
    await this.save();
    return { financialYear: fy, sequence, invoiceNumber: invoiceNumberFor(fy, sequence) };
  }

  /** Generate a full GST invoice for a bill, issuing the next number. */
  async invoiceFor(bill: Bill, opts: Omit<GenerateInvoiceInput, 'bill' | 'invoiceNumber' | 'financialYear' | 'sequence'> = {}): Promise<GstInvoice> {
    const n = await this.next(opts.invoiceDate ?? new Date());
    return generateInvoice({ ...opts, bill, ...n });
  }
}

export { TODO_OWNER };
