/**
 * US01521: the vendors' live bidding screen. Logic lives in src/modules/auction.ts (tested; Node's test runner cannot load
 * .tsx and the project has no UI framework yet). A screen renders `best()`, `closesAt` and streams `events`.
 */
export { ReverseAuction, auctionModule, DEFAULT_RULES, type AuctionEvent, type AuctionRules, type Bid } from "../modules/auction.ts";
