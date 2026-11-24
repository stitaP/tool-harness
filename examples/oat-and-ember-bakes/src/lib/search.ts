/**
 * US01520: special searches, including millet cookies.
 *
 * Owner requirement: "Our special searches include millet cookies: Ragi Chocolate cookie, Butterscotch Millets cookie,
 * Mango Malt cookie, and so on." The index is built from the owner-approved catalog (src/catalog.ts): a cookie is a millet
 * cookie when its recipe uses a millet (ragi/finger millet, jowar, bajra, foxtail). The owner's own search phrases are kept
 * as synonyms so they find the right cookie.
 */
import { APPROVED_SKUS, type CatalogSku } from "../catalog.ts";

export const MILLETS = ["ragi", "finger millet", "jowar", "bajra", "foxtail", "millet"];

/** The owner's own search phrases and the catalog cookie each means. */
export const SYNONYMS: Record<string, string> = {
  "ragi chocolate cookie": "SKU-001",
  "butterscotch millets cookie": "SKU-005",
  "mango malt cookie": "SKU-004",
};

export interface SearchDoc { sku: CatalogSku; millet: boolean; millets: string[]; text: string }
export interface SearchOptions { millet?: boolean; eggless?: boolean; maxPriceInr?: number }

export function buildIndex(skus: readonly CatalogSku[] = APPROVED_SKUS): SearchDoc[] {
  return skus.map((sku) => {
    const recipe = sku.coreIngredientsPer10KgDoughBatch.toLowerCase();
    const millets = MILLETS.filter((m) => recipe.includes(m) && m !== "millet");
    return { sku, millet: millets.length > 0 || /\bmillet\b/.test(recipe), millets, text: `${sku.name} ${recipe}`.toLowerCase() };
  });
}

const words = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(" ").filter((w) => w.length > 1).map((w) => w.replace(/s$/, ""));

/** Cookies matching every word of the query (or an owner synonym), filtered; best name matches first. */
export function search(query: string, opts: SearchOptions = {}, index: SearchDoc[] = buildIndex()): CatalogSku[] {
  const q = query.trim().toLowerCase();
  const syn = SYNONYMS[q.replace(/s$/, "")] ?? SYNONYMS[q];
  let hits = index.filter((d) => syn ? d.sku.id === syn : words(q).every((w) => d.text.includes(w) || (w === "millet" && d.millet)));
  if (opts.millet) hits = hits.filter((d) => d.millet);
  if (opts.eggless) hits = hits.filter((d) => d.sku.dietary.eggless);
  if (opts.maxPriceInr !== undefined) hits = hits.filter((d) => d.sku.mrpInr <= opts.maxPriceInr!);
  const inName = (d: SearchDoc) => words(q).filter((w) => d.sku.name.toLowerCase().includes(w)).length;
  return hits.sort((a, b) => inName(b) - inName(a)).map((d) => d.sku);
}

export interface MilletResult { id: string; name: string; millets: string[]; priceInr: number }

/** What the millet search page renders: millet cookies matching the query, with their millets and price. */
export function milletSearch(query = "", opts: Omit<SearchOptions, "millet"> = {}): MilletResult[] {
  const index = buildIndex();
  return search(query || "millet", { ...opts, millet: true }, index).map((sku) => {
    const d = index.find((x) => x.sku.id === sku.id)!;
    return { id: sku.id, name: sku.name, millets: d.millets, priceInr: sku.mrpInr };
  });
}
