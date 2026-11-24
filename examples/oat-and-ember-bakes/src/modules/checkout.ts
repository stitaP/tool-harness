/**
 * US01518: checkout shipping rules for Oat & Ember Bakes.
 *
 * Free shipping on orders above INR 599 (owner-approved in the spec, design-2026-11-18 source.md line 38);
 * flat INR 60 shipping below the threshold. The threshold and fee are read from the shipping config so the
 * checkout offer never drifts from the approved numbers.
 */

import shippingConfig from "../config/shipping.json" with { type: "json" };

export interface ShippingRule {
  freeShippingAboveInr: number;
  flatShippingFeeBelowInr: number;
  currency: string;
}

function readShipping(): ShippingRule {
  const s = (shippingConfig as { shipping?: Partial<ShippingRule> }).shipping ?? {};
  return {
    freeShippingAboveInr: s.freeShippingAboveInr ?? 599,
    flatShippingFeeBelowInr: s.flatShippingFeeBelowInr ?? 60,
    currency: s.currency ?? "INR",
  };
}

export const shippingRule: ShippingRule = readShipping();

/** Shipping fee for an order total in INR (before shipping). */
export function shippingFeeFor(orderTotalInr: number): number {
  const rule = shippingRule;
  if (orderTotalInr > rule.freeShippingAboveInr) return 0;
  return rule.flatShippingFeeBelowInr;
}

/** True when the order qualifies for the free shipping offer. */
export function isFreeShipping(orderTotalInr: number): boolean {
  return orderTotalInr > shippingRule.freeShippingAboveInr;
}
