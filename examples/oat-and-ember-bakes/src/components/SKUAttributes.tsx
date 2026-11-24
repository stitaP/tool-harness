/**
 * US01514: per-SKU production and commercial attribute maintenance.
 *
 * Plain TypeScript module (the project has no UI framework, so no JSX and no
 * React import here — `tsc --noEmit` must keep passing).
 */

import { CATALOG_GST_RATE, type CatalogSku } from "../catalog.js";

/** GST rate applied to owner-approved MRPs (owner data: incl. 18% GST). */
export const SKU_GST_RATE = CATALOG_GST_RATE;

/** Required production/commercial attributes for every owner-approved SKU. */
export interface SkuAttributeFields {
  /** Pack size label, e.g. "200 g pouch". */
  packSizeLabel: string;
  /** MRP in INR inclusive of 18% GST. */
  mrpInr: number;
  /** GST rate applied, incl. 18% GST. */
  gstRate: number;
  /** Shelf life in days. */
  shelfLifeDays: number;
  /** Core ingredients per 10 kg dough batch. */
  coreIngredientsPer10KgDoughBatch: string;
  /** Dietary and allergen facts captured per SKU. */
  dietaryAndAllergens: string;
}

/** MRP incl. 18% GST: the owner-approved MRP already carries GST. */
export function mrpIncludingGst(sku: Pick<CatalogSku, "mrpInr">, gstRate: number = SKU_GST_RATE): number {
  return Math.round(sku.mrpInr * (1 + gstRate));
}

/** MRP exclusive of GST (for internal calculation display). */
export function mrpExclusiveGst(sku: Pick<CatalogSku, "mrpInr">, gstRate: number = SKU_GST_RATE): number {
  return Math.round(sku.mrpInr / (1 + gstRate));
}

/** Whether a SKU carries an allergen / dietary flag. */
export function hasAllergen(sku: CatalogSku, allergen: string): boolean {
  const needle = allergen.trim().toLowerCase();
  if (!needle) return false;
  return sku.dietary.contains.some((c: string) => c.toLowerCase().includes(needle));
}

/** Whether the SKU is 100% eggless. */
export function isEggless(sku: CatalogSku): boolean {
  return sku.dietary.eggless;
}

/** Required attributes for a SKU; missing ones are flagged for maintenance. */
export function requiredAttributes(sku: CatalogSku): SkuAttributeFields {
  return {
    packSizeLabel: sku.packSizeLabel,
    mrpInr: sku.mrpInr,
    gstRate: SKU_GST_RATE,
    shelfLifeDays: sku.shelfLifeDays,
    coreIngredientsPer10KgDoughBatch: sku.coreIngredientsPer10KgDoughBatch,
    dietaryAndAllergens: sku.dietary.eggless ? "100% eggless" : "contains egg",
  };
}

/** TODO_OWNER: owner-approved pack size / MRP / GST / shelf life / ingredients / allergens not yet confirmed for all SKUs. */
export const TODO_OWNER_ATTRIBUTES: string[] = [
  "Owner-approved pack size, MRP incl. 18% GST, shelf life, core ingredients per 10 kg dough batch, dietary and allergens for each SKU",
];
