/**
 * Owner-approved daily production target for Oat & Ember Bakes.
 *
 * Source of truth: owner data given on 2026-11-18
 * (.stitap/design/design-2026-11-18/source.md, "Production target
 * (decided 2026-11-18)": "600 packets a day: 100 packets of each of the six
 * SKUs above").
 *
 * The owner approved a daily production target of 600 packets before the ERPNext
 * production plan is built, so the plan is built from real numbers. The daily
 * target is split into 100 packets per SKU across the six owner-approved SKUs.
 * No alternative target (for example 400 packets) is used.
 */

import { APPROVED_SKUS } from "./catalog.ts";

/** Owner-approved daily production target: 600 packets per day. */
export const PRODUCTION_DAILY_TARGET = 600;

/** Owner-approved per-SKU production target: 100 packets per SKU. */
export const PRODUCTION_TARGET_PER_SKU = 100;

/** Daily production target per owner-approved SKU, keyed by SKU id. */
export const PRODUCTION_DAILY_TARGET_BY_SKU: Record<string, number> =
  Object.fromEntries(
    APPROVED_SKUS.map((sku: { id: string }) => [sku.id, PRODUCTION_TARGET_PER_SKU]),
  );

/** Total packets planned per day across all owner-approved SKUs. */
export const PRODUCTION_DAILY_TARGET_TOTAL =
  PRODUCTION_DAILY_TARGET;
