/**
 * US01512: organic claim badge for the storefront.
 *
 * The same rule as erpnext/catalog/organic_claims.py: a product may say "organic" only while every organic ingredient's
 * supplier certificate is approved (NPOP or PGS), numbered and not expired; otherwise it says "made with natural
 * ingredients" and lists the ingredient without the word "organic". The project has no UI framework yet, so this file
 * exports plain functions a page can render; no React or JSX is needed.
 */

export interface OrganicCertificate {
  status: "pending" | "approved" | "expired" | "revoked";
  number: string | null;
  scheme: "NPOP" | "PGS" | null;
  expiry_date: string | null; // YYYY-MM-DD
}

export const NATURAL_LABEL = "made with natural ingredients";

export function isCertificateValid(cert: OrganicCertificate | null | undefined, today: Date = new Date()): boolean {
  if (!cert || cert.status !== "approved" || !cert.number || !cert.expiry_date) return false;
  if (cert.scheme !== "NPOP" && cert.scheme !== "PGS") return false;
  const expiry = new Date(`${cert.expiry_date}T23:59:59`);
  return !Number.isNaN(expiry.getTime()) && expiry.getTime() >= today.getTime();
}

/** Badge text: "organic" only when every organic claim has a valid certificate. */
export function organicBadgeText(certificates: (OrganicCertificate | null)[], today: Date = new Date()): string {
  return certificates.length > 0 && certificates.every((c) => isCertificateValid(c, today)) ? "organic" : NATURAL_LABEL;
}

/** An ingredient as shown on the page: "organic jaggery powder" becomes "jaggery powder" until its claim is valid. */
export function displayIngredient(ingredient: string, claimAllowed: boolean): string {
  return claimAllowed ? ingredient : ingredient.replace(/\borganic\s+/i, "").trim();
}
