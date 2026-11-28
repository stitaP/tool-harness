/**
 * US01519: the storefront's "trending worldwide" section (logic; src/components/TrendingCookies.tsx re-exports it).
 *
 * Owner requirement: the front end presents many of the cookies trending in the market worldwide. The candidates in
 * src/data/trending.json come from industry trend reports and are only proposals: the storefront shows an entry only once
 * the owner has approved it (the card's "approved list enforced"), sorted by rank and capped. Each shown trend links to the
 * shop's own cookies that fit it, when there are any.
 */
import { APPROVED_SKUS } from "../catalog.ts";

export interface Trend { id: string; name: string; region: string; rank: number; approved: boolean; matches_sku: string[]; source: string }
export interface TrendCard { id: string; title: string; region: string; ourCookies: string[] }

/** The trends the storefront shows: approved only, by rank, at most `limit`, each with the shop's matching cookies. */
export function storefrontTrending(trends: readonly Trend[], limit = 6): TrendCard[] {
  return trends.filter((t) => t.approved).sort((a, b) => a.rank - b.rank).slice(0, Math.max(0, limit)).map((t) => ({
    id: t.id, title: t.name, region: t.region,
    ourCookies: t.matches_sku.map((id) => APPROVED_SKUS.find((s) => s.id === id)?.name).filter((n): n is string => !!n),
  }));
}
