/**
 * Legal placeholder status for Oat & Ember Bakes.
 *
 * Owner decisions (2026-11-18), from .stitap/design/design-2026-11-18/source.md:
 * - GSTIN 37AAAAA0000A1Z5 is a fictional format and a PLACEHOLDER.
 * - FSSAI licence 10000000000000 is a PLACEHOLDER until confirmed as issued.
 * - Treat both as pending: use in test data and drafts only, show "pending"
 *   on any public page, label or invoice, and never publish or print real
 *   numbers before owner confirmation.
 */

export type LegalStatus = "confirmed" | "pending" | "placeholder";

/** GSTIN marked by the owner as a fictional format — placeholder until confirmed. */
export const GSTIN_PLACEHOLDER = "37AAAAA0000A1Z5";

/** GSTIN pending status. */
export const GSTIN_STATUS: LegalStatus = "pending";

/** FSSAI State/Central Licence No. — placeholder until confirmed as issued. */
export const FSSAI_LICENCE_PLACEHOLDER = "10000000000000";

/** FSSAI licence pending status. */
export const FSSAI_LICENCE_STATUS: LegalStatus = "pending";

/**
 * Organic certificate status. TODO_OWNER: whether any organic certificate
 * exists — the owner has not confirmed yet.
 */
export const ORGANIC_CERTIFICATE_STATUS: LegalStatus = "pending";

/** Support contact from the owner-approved legal details. */
export const SUPPORT_EMAIL = "hello@oatandember.in";
export const SUPPORT_PHONE = "+91 90000 12345";

/** Display value for pending placeholders on public pages, labels or invoices. */
export const GSTIN_PLACEHOLDER_DISPLAY = "Pending";
export const FSSAI_LICENCE_PLACEHOLDER_DISPLAY = "Pending";

/** True when a legal value is still a placeholder and must not be published. */
export function isPendingLegalStatus(status: LegalStatus): boolean {
  return status === "pending" || status === "placeholder";
}

/** True when a legal value is confirmed and safe to publish or print. */
export function isConfirmedLegalStatus(status: LegalStatus): boolean {
  return status === "confirmed";
}
