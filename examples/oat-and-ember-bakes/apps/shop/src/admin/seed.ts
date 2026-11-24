/**
 * US0172: the shop's product records, built only from the owner-approved catalog (src/catalog.ts).
 *
 * Medusa v2 is not installed here (no Docker), so this produces the seed data in Medusa's product shape and checks it;
 * once Medusa runs, a seed script feeds `buildSeed()` to its admin API. Prices are in paise, INR, with 18% GST included
 * (the owner's MRPs). No GSTIN, FSSAI number or other placeholder identifier is seeded, and no SKU outside the catalog.
 * Payment is the company's own gateway (US01525), not Razorpay.
 */
import { APPROVED_SKUS, CATALOG_GST_RATE } from "../../../../src/catalog.ts";
import { BRAND_NAME } from "../../../../src/brand.ts";

export interface SeedProduct {
  title: string; handle: string; status: "published"; collection: string;
  variants: { title: string; sku: string; prices: { currency_code: "inr"; amount: number }[] }[];
  metadata: { pack: string; shelf_life_days: number; eggless: boolean; contains: string[]; gst_rate: number; tax_inclusive: true };
}

const handle = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function buildSeed(): SeedProduct[] {
  return APPROVED_SKUS.map((s) => ({
    title: s.name, handle: handle(s.name), status: "published", collection: BRAND_NAME,
    variants: [{ title: s.packSizeLabel, sku: s.id, prices: [{ currency_code: "inr", amount: s.mrpInr * 100 }] }],
    metadata: { pack: s.packSizeLabel, shelf_life_days: s.shelfLifeDays, eggless: s.dietary.eggless, contains: [...s.dietary.contains], gst_rate: CATALOG_GST_RATE, tax_inclusive: true },
  }));
}

/** Problems with a seed (empty when it is safe to load). */
export function checkSeed(seed: SeedProduct[], forbidden: string[] = []): string[] {
  const p: string[] = [];
  const ids = new Set(APPROVED_SKUS.map((s) => s.id));
  if (seed.length !== APPROVED_SKUS.length) p.push(`expected ${APPROVED_SKUS.length} products, got ${seed.length}`);
  for (const prod of seed) {
    for (const v of prod.variants) {
      if (!ids.has(v.sku)) p.push(`${v.sku} is not in the owner catalog`);
      const sku = APPROVED_SKUS.find((s) => s.id === v.sku);
      if (sku && v.prices[0]?.amount !== sku.mrpInr * 100) p.push(`${v.sku} price differs from the owner MRP`);
    }
    if (!prod.metadata.tax_inclusive || prod.metadata.gst_rate !== 0.18) p.push(`${prod.handle}: prices must include 18% GST`);
  }
  const text = JSON.stringify(seed);
  for (const f of forbidden) if (f && text.includes(f)) p.push(`a placeholder identifier is in the seed (${f.slice(0, 4)}…)`);
  if (/razorpay/i.test(text)) p.push("Razorpay must not be configured (owner: own payment system)");
  return p;
}
