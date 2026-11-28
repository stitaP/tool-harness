// US0436: INR menu pricing with 5% restaurant service GST (epic MF043 / E4).
//
// Prices are entered GST-INCLUSIVE in INR; the 5% GST is split as CGST 2.5% +
// SGST 2.5% on invoices (see src/modules/gstInvoice.ts, reused below).
//
// Data file: data/menu-pricing.json — written ONLY by this module, with
// write-to-temp-then-rename (writeJsonAtomic) and a per-file in-process lock
// (promise chain) around read-modify-write so two apps cannot lose an update.
//
// Reused: GST_RATE_PERCENT / DEFAULT_HSN_SAC from src/modules/gstInvoice.ts
// (US0416) and the atomic JSON store from src/lib/jsonStore.ts.

import { getDataDir, readJson, writeJsonAtomic } from '../lib/jsonStore.ts';
import { GST_RATE_PERCENT, DEFAULT_HSN_SAC } from './gstInvoice.ts';

export const MENU_PRICING_FILE = 'menu-pricing.json';
export const MENU_GST_PERCENT = GST_RATE_PERCENT; // 5 (restaurant service)

export interface PriceView {
  priceInr: number; // GST-inclusive price as entered
  gstInr: number; // GST portion of the price
  netInr: number; // price without GST
}

export interface MenuPricingFile {
  gstPercent: number;
  hsnSac: string;
  items: Record<string, { priceInr: number; updatedAt: string }>;
  variants: Record<string, { itemId: string; name: string; priceInr: number; updatedAt: string }>;
  addOns: Record<string, { itemId: string; name: string; priceInr: number; updatedAt: string }>;
}

function emptyFile(): MenuPricingFile {
  return {
    gstPercent: MENU_GST_PERCENT,
    hsnSac: DEFAULT_HSN_SAC, // TODO_OWNER: replace with the restaurant's real HSN/SAC code
    items: {},
    variants: {},
    addOns: {},
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// Per-file in-process lock (promise chain) so concurrent read-modify-write
// calls from different callers cannot lose an update.
let lock: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = lock.then(fn, fn);
  lock = run.catch(() => {});
  return run;
}

export function loadMenuPricing(dir: string = getDataDir()): MenuPricingFile {
  const file = readJson<MenuPricingFile>(dir, MENU_PRICING_FILE, emptyFile());
  return { ...emptyFile(), ...file, items: file.items ?? {}, variants: file.variants ?? {}, addOns: file.addOns ?? {} };
}

export function saveMenuPricing(file: MenuPricingFile, dir: string = getDataDir()): void {
  writeJsonAtomic(dir, MENU_PRICING_FILE, file);
}

/** GST-inclusive price -> { priceInr, gstInr, netInr } at 5%. */
export function priceView(item: { price?: number; priceInr?: number }): PriceView {
  const priceInr = round2(item.priceInr ?? item.price ?? 0);
  const netInr = round2((priceInr * 100) / (100 + MENU_GST_PERCENT));
  const gstInr = round2(priceInr - netInr);
  return { priceInr, gstInr, netInr };
}

export function gstRatePercent(): number {
  return MENU_GST_PERCENT;
}

/** Owner/manager sets the GST-inclusive INR price of a menu item. */
export async function updatePrice(
  itemId: string,
  priceInr: number,
  dir: string = getDataDir(),
): Promise<{ id: string; price: number; priceInr: number }> {
  if (!itemId || typeof itemId !== 'string') throw new Error('itemId is required');
  if (!Number.isFinite(priceInr) || priceInr < 0) throw new Error('priceInr must be a non-negative number');
  return withLock(async () => {
    const file = loadMenuPricing(dir);
    file.items[itemId] = { priceInr: round2(priceInr), updatedAt: new Date().toISOString() };
    saveMenuPricing(file, dir);
    return { id: itemId, price: round2(priceInr), priceInr: round2(priceInr) };
  });
}

/** Owner/manager sets the INR price of a half/full variant. */
export async function updateVariantPrice(
  variantId: string,
  priceInr: number,
  dir: string = getDataDir(),
): Promise<{ id: string; priceInr: number }> {
  if (!Number.isFinite(priceInr) || priceInr < 0) throw new Error('priceInr must be a non-negative number');
  return withLock(async () => {
    const file = loadMenuPricing(dir);
    const existing = file.variants[variantId];
    file.variants[variantId] = {
      itemId: existing?.itemId ?? 'TODO_OWNER-item',
      name: existing?.name ?? variantId,
      priceInr: round2(priceInr),
      updatedAt: new Date().toISOString(),
    };
    saveMenuPricing(file, dir);
    return { id: variantId, priceInr: round2(priceInr) };
  });
}

/** Owner/manager sets the INR price of an add-on. */
export async function updateAddOnPrice(
  addOnId: string,
  priceInr: number,
  dir: string = getDataDir(),
): Promise<{ id: string; priceInr: number }> {
  if (!Number.isFinite(priceInr) || priceInr < 0) throw new Error('priceInr must be a non-negative number');
  return withLock(async () => {
    const file = loadMenuPricing(dir);
    const existing = file.addOns[addOnId];
    file.addOns[addOnId] = {
      itemId: existing?.itemId ?? 'TODO_OWNER-item',
      name: existing?.name ?? addOnId,
      priceInr: round2(priceInr),
      updatedAt: new Date().toISOString(),
    };
    saveMenuPricing(file, dir);
    return { id: addOnId, priceInr: round2(priceInr) };
  });
}

export interface BillLine {
  itemId: string;
  quantity?: number;
  priceInr?: number; // explicit price wins over the stored price
  variantId?: string;
  addOnIds?: string[];
}

export interface BillView {
  lines: Array<{ itemId: string; quantity: number; priceInr: number; totalInr: number }>;
  totalInr: number; // GST-inclusive grand total
  netInr: number;
  gstInr: number;
  tax: { cgstInr: number; sgstInr: number; ratePercent: number };
}

/** Bill for a set of lines; GST-inclusive totals split into CGST + SGST. */
export function billView(lines: BillLine[], dir: string = getDataDir()): BillView {
  const file = loadMenuPricing(dir);
  const outLines = lines.map((l) => {
    const quantity = l.quantity ?? 1;
    let priceInr = l.priceInr ?? file.items[l.itemId]?.priceInr ?? 0;
    if (l.variantId && file.variants[l.variantId]) priceInr = file.variants[l.variantId].priceInr;
    for (const id of l.addOnIds ?? []) {
      if (file.addOns[id]) priceInr += file.addOns[id].priceInr;
    }
    priceInr = round2(priceInr);
    return { itemId: l.itemId, quantity, priceInr, totalInr: round2(priceInr * quantity) };
  });
  const totalInr = round2(outLines.reduce((s, l) => s + l.totalInr, 0));
  const { netInr, gstInr } = priceView({ priceInr: totalInr });
  return {
    lines: outLines,
    totalInr,
    netInr,
    gstInr,
    tax: { cgstInr: round2(gstInr / 2), sgstInr: round2(gstInr / 2), ratePercent: MENU_GST_PERCENT },
  };
}

/** HSN/SAC placeholder validation: flags TODO_OWNER placeholders. */
export function validateHsnSac(code?: string, dir: string = getDataDir()): { hsnSac: string; isPlaceholder: boolean } {
  const hsnSac = code ?? loadMenuPricing(dir).hsnSac ?? DEFAULT_HSN_SAC;
  return { hsnSac, isPlaceholder: /TODO_OWNER/i.test(hsnSac) };
}
