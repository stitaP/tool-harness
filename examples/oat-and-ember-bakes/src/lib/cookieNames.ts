/**
 * US01513: the earlier cookie naming is used only as replaced by the new catalog.
 *
 * Owner data (2026-11-18): the first request named chocolate, vanilla, badam and milk cookies; the owner catalog
 * (src/catalog.ts) replaces it. The owner gave no one-to-one mapping, so none is invented: an old name is retired, is
 * never shown to customers, and a search for it answers with the current catalog instead.
 * src/data/cookies.json holds the same list for other systems (ERPNext, the site); a test keeps the two in step.
 */
import { APPROVED_SKUS, type CatalogSku } from "../catalog.ts";

/** The earlier cookie names, kept only as replaced references. */
export const REPLACED_COOKIE_NAMES: readonly string[] = ["Chocolate Cookies", "Vanilla Cookies", "Badam Cookies", "Milk Cookies"];

export type NameLookup =
  | { status: "current"; sku: CatalogSku }
  | { status: "replaced"; name: string; message: string; current: string[] }
  | { status: "unknown"; name: string };

const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, " ").replace(/s$/, "");

/** What a search for `name` should show: the cookie, a "replaced" notice with the current range, or nothing. */
export function lookupCookieName(name: string): NameLookup {
  const n = norm(name);
  const sku = APPROVED_SKUS.find((s) => norm(s.name) === n);
  if (sku) return { status: "current", sku };
  const old = REPLACED_COOKIE_NAMES.find((r) => norm(r) === n);
  if (old) {
    const current = APPROVED_SKUS.map((s) => s.name);
    return { status: "replaced", name: old, message: `${old} are no longer made: our range was replaced by ${current.length} new cookies.`, current };
  }
  return { status: "unknown", name: name.trim() };
}

/** The customer-facing name of a SKU: always the catalog name. */
export function customerFacingName(skuId: string): string {
  const sku = APPROVED_SKUS.find((s) => s.id === skuId);
  if (!sku) throw new Error(`unknown SKU ${skuId}`);
  return sku.name;
}

/**
 * Replaced names that a customer-facing text still uses. Current names are taken out first, so "Ragi Chocolate
 * Cookies" does not count as the retired "Chocolate Cookies".
 */
export function replacedNamesIn(text: string): string[] {
  let rest = text.toLowerCase();
  for (const s of APPROVED_SKUS) rest = rest.split(s.name.toLowerCase()).join(" ");
  return REPLACED_COOKIE_NAMES.filter((r) => new RegExp(`\\b${r.toLowerCase().replace(/s$/, "")}s?\\b`).test(rest));
}
