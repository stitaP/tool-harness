/**
 * US01519: storefront trending section. The project has no UI framework yet and Node's test runner cannot load .tsx,
 * so the logic lives in src/lib/trending.ts (tested) and this component file re-exports it for the page.
 */
export { storefrontTrending, type Trend, type TrendCard } from "../lib/trending.ts";
