/**
 * Owner-approved product catalog for Oat & Ember Bakes.
 *
 * Source of truth: owner data given on 2026-11-18
 * (.stitap/design/design-2026-11-18/source.md, "Owner data: brand, legal,
 * catalog and operations" and design/owner-data.md).
 *
 * The owner-approved catalog replaces the earlier chocolate, vanilla, badam
 * and milk cookie plan names. Use these names exactly; do not invent recipes
 * or claims.
 *
 * Inputs still needed from the owner (TODO_OWNER, not guessed here):
 * - Whether "organic jaggery powder" may be called organic on packs and the
 *   site (supplier organic certificate status is still pending — see
 *   src/legalPlaceholder.ts).
 * - Core ingredients per 10 kg dough batch for any SKU not yet captured.
 */

/** GST rate applied to owner-approved MRPs (owner data: incl. 18% GST). */
export const CATALOG_GST_RATE = 0.18;

/** Allergen / dietary facts captured per SKU. */
export interface CatalogDietary {
  /** True when the SKU is 100% eggless. */
  eggless: boolean;
  /** Allergens present, e.g. dairy, wheat (gluten), soy, tree nuts (cashews). */
  contains: string[];
}

/** One owner-approved SKU with pack, price, shelf life and recipe facts. */
export interface CatalogSku {
  /** Stable catalog key, e.g. "SKU-001". */
  id: string;
  /** Owner-approved SKU name, used exactly as approved. */
  name: string;
  /** Pack size label, e.g. "200 g pouch". */
  packSizeLabel: string;
  /** Pack size in grams (0 for box/set packs expressed in pieces). */
  packSizeG: number;
  /** Owner-approved MRP in INR (inclusive of 18% GST). */
  mrpInr: number;
  /** Shelf life in days. */
  shelfLifeDays: number;
  dietary: CatalogDietary;
  /** Core ingredients per 10 kg dough batch. */
  coreIngredientsPer10KgDoughBatch: string;
}

/** Owner-approved SKU: Ragi Chocolate Cookies. */
export const RAGI_CHOCOLATE_COOKIES: CatalogSku = {
  id: "SKU-001",
  name: "Ragi Chocolate Cookies",
  packSizeLabel: "200 g pouch",
  packSizeG: 200,
  mrpInr: 220,
  shelfLifeDays: 60,
  dietary: {
    eggless: true,
    contains: ["dairy", "wheat (gluten)"],
  },
  coreIngredientsPer10KgDoughBatch:
    "Sprouted ragi (finger millet) flour 3.2 kg; whole wheat atta 1.2 kg; unsalted butter 2.2 kg; organic jaggery powder 1.8 kg; Dutch-processed cocoa powder and 55% dark chocolate chips 1.4 kg; baking powder, rock salt and vanilla 200 g",
};

/** Owner-approved SKU: Mini Chocochip Cookies. */
export const MINI_CHOCOCHIP_COOKIES: CatalogSku = {
  id: "SKU-002",
  name: "Mini Chocochip Cookies",
  packSizeLabel: "150 g jar/pouch",
  packSizeG: 150,
  mrpInr: 180,
  shelfLifeDays: 60,
  dietary: {
    eggless: true,
    contains: ["dairy", "wheat (gluten)", "soy (lecithin)"],
  },
  coreIngredientsPer10KgDoughBatch:
    "Refined wheat flour (maida) 3.8 kg; cultured butter 2.3 kg; caster and brown sugar blend 2.1 kg; mini semi-sweet choco chips 1.6 kg; milk solids, baking soda and vanilla extract 200 g",
};

/** Owner-approved SKU: Delight Chocoflow Cookies. */
export const DELIGHT_CHOCOFLOW_COOKIES: CatalogSku = {
  id: "SKU-003",
  name: "Delight Chocoflow Cookies",
  packSizeLabel: "Box of 6 (240 g)",
  packSizeG: 240,
  mrpInr: 320,
  shelfLifeDays: 45,
  dietary: {
    eggless: true,
    contains: ["dairy", "wheat (gluten)", "soy"],
  },
  coreIngredientsPer10KgDoughBatch:
    "Maida and cocoa cookie shell dough 5.8 kg (flour, butter, icing sugar, cocoa); molten dark and milk chocolate ganache core 3.4 kg (couverture chocolate, fresh cream, liquid glucose); sea salt and espresso pinch 800 g",
};

/** Owner-approved SKU: Crunchy Millet Cookies — Mango. */
export const CRUNCHY_MILK_COOKIE_MANGO: CatalogSku = {
  id: "SKU-004",
  name: "Crunchy Millet Cookies — Mango",
  packSizeLabel: "200 g pouch",
  packSizeG: 200,
  mrpInr: 210,
  shelfLifeDays: 60,
  dietary: {
    eggless: true,
    contains: ["dairy"],
  },
  coreIngredientsPer10KgDoughBatch:
    "Foxtail and jowar millet flour blend 3.6 kg; unsalted butter 2.2 kg; cane sugar 1.9 kg; freeze-dried Alphonso mango powder and candied mango bits 1.5 kg; custard powder, cardamom and leavening 800 g",
};

/** Owner-approved SKU: Crunchy Millet Cookies — Butterscotch. */
export const CRUNCHY_MILK_COOKIE_BUTTERSCOTCH: CatalogSku = {
  id: "SKU-005",
  name: "Crunchy Millet Cookies — Butterscotch",
  packSizeLabel: "200 g pouch",
  packSizeG: 200,
  mrpInr: 210,
  shelfLifeDays: 60,
  dietary: {
    eggless: true,
    contains: ["dairy", "tree nuts (cashews)"],
  },
  coreIngredientsPer10KgDoughBatch:
    "Jowar and bajra millet flour blend 3.5 kg; salted butter 2.3 kg; dark brown sugar 1.8 kg; house-made crunchy cashew-caramel butterscotch nibs 1.7 kg; milk powder, caramel essence and baking soda 700 g",
};

/** Owner-approved SKU: Strawberry Cookies. */
export const STRAWBERRY_COOKIES: CatalogSku = {
  id: "SKU-006",
  name: "Strawberry Cookies",
  packSizeLabel: "200 g pouch",
  packSizeG: 200,
  mrpInr: 230,
  shelfLifeDays: 45,
  dietary: {
    eggless: true,
    contains: ["dairy", "wheat (gluten)"],
  },
  coreIngredientsPer10KgDoughBatch:
    "Refined wheat flour 3.7 kg; unsalted butter 2.3 kg; icing sugar 2.0 kg; freeze-dried Mahabaleshwar strawberry crush and chunks 1.4 kg; white chocolate bits, beetroot natural colour and vanilla 600 g",
};

/** All six owner-approved SKUs, in owner-approved order. */
export const APPROVED_SKUS: readonly CatalogSku[] = [
  RAGI_CHOCOLATE_COOKIES,
  MINI_CHOCOCHIP_COOKIES,
  DELIGHT_CHOCOFLOW_COOKIES,
  CRUNCHY_MILK_COOKIE_MANGO,
  CRUNCHY_MILK_COOKIE_BUTTERSCOTCH,
  STRAWBERRY_COOKIES,
];

/** MRP inclusive of the 18% GST, as approved by the owner. */
export const APPROVED_MRPS_INR: readonly number[] = APPROVED_SKUS.map(
  (sku) => sku.mrpInr,
);

/** Shelf lives in days approved by the owner. */
export const APPROVED_SHELF_LIVES_DAYS: readonly number[] = APPROVED_SKUS.map(
  (sku) => sku.shelfLifeDays,
);
