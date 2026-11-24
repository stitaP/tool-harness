/**
 * US01520: storefront millet cookie search. Logic lives in src/lib/search.ts (tested; Node's test runner cannot load
 * .tsx and the project has no UI framework yet); this component file re-exports what the page renders.
 */
export { milletSearch, search, type MilletResult, type SearchOptions } from "../lib/search.ts";
