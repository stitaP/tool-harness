/**
 * Owner-approved operations facts for Oat & Ember Bakes.
 *
 * Source of truth: owner data given on 2026-11-18
 * (.stitap/design/design-2026-11-18/source.md, "Owner data: brand, legal,
 * catalog and operations" and design/owner-data.md).
 *
 * The story summary, production and quality notes, packaging and fulfilment
 * facts, shipping rules and support details are captured here exactly as the
 * owner approved them. No operational fact is invented here; anything missing
 * is marked TODO_OWNER and must be confirmed by the owner before use.
 */

/** Founders' story summary, approved by the owner (2026-11-18). */
export const FOUNDERS_STORY_SUMMARY =
  "Launched in November 2026 by Meera and Kabir in Visakhapatnam with a single goal: pairing wholesome regional grains like ragi, jowar and foxtail millet with indulgent, bakery-style flavours (molten chocoflow centres, real fruit crushes and crunchy butterscotch), all crafted 100% eggless with zero artificial preservatives.";

/** Production and quality notes, approved by the owner (2026-11-18). */
export const PRODUCTION_AND_QUALITY = {
  bakingMethod:
    "baked daily in temperature-controlled convection deck ovens",
  restingPeriodHours: 12,
  qualityNote:
    "every batch rests 12 hours before chocolate enrobing or core-filling to lock in crunch and shelf stability",
} as const;

/** Packaging and fulfilment notes, approved by the owner (2026-11-18). */
export const PACKAGING_AND_FULFILMENT = {
  packaging: "food-grade, heat-sealed barrier pouches and rigid gift boxes",
  freeShippingAboveInr: 599,
  flatShippingFeeBelowInr: 60,
} as const;

/** Shipping and support details, approved by the owner (2026-11-18). */
export const SHIPPING_AND_SUPPORT = {
  dispatchWindowHours: 24,
  dispatchWindowAcrossIndia: true,
  supportEmail: "hello@oatandember.in",
  supportPhone: "+91 90000 12345",
} as const;
