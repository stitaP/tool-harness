/**
 * US01521: live reverse auction for raw materials ("stock-exchange-style bidding: live bids, not only sealed quotations").
 *
 * Vendors bid the price DOWN while the auction is open; every bid must beat the current best by at least the minimum step,
 * a bid in the last minutes extends the close (no last-second sniping), only qualified vendors may bid, and each change
 * is an event a live screen can stream. The whole module can be switched off. Sealed quotes stay in US0161.
 * TODO_OWNER: the real bidding rules (step, extension, duration, reserve price); the defaults below are placeholders.
 */

export interface AuctionRules { minStepInr: number; extendWithinMs: number; extendByMs: number; reservePriceInr?: number }
export const DEFAULT_RULES: AuctionRules = { minStepInr: 0.5, extendWithinMs: 2 * 60_000, extendByMs: 2 * 60_000 };

export type AuctionState = "scheduled" | "open" | "closed" | "cancelled";
export interface Bid { vendor: string; priceInr: number; at: number }
export interface AuctionEvent { at: number; type: "opened" | "bid" | "extended" | "closed" | "cancelled"; vendor?: string; priceInr?: number; closesAt?: number }

/** Whether reverse auctions are enabled for the company (the card's "disable auction module"). */
export const auctionModule = { enabled: true };

export class ReverseAuction {
  state: AuctionState = "scheduled";
  readonly bids: Bid[] = [];
  readonly events: AuctionEvent[] = [];
  closesAt: number;
  readonly item: string;
  readonly qualified: ReadonlySet<string>;
  readonly rules: AuctionRules;
  private startsAt: number;

  constructor(item: string, startsAt: number, durationMs: number, qualified: Iterable<string>, rules: AuctionRules = DEFAULT_RULES) {
    if (!auctionModule.enabled) throw new Error("the auction module is switched off");
    this.item = item; this.startsAt = startsAt; this.closesAt = startsAt + durationMs; this.qualified = new Set(qualified); this.rules = rules;
  }

  /** The lowest bid so far (the price to beat). */
  best(): Bid | undefined { return this.bids.reduce<Bid | undefined>((b, x) => (!b || x.priceInr < b.priceInr ? x : b), undefined); }

  /** Move the auction along the clock: scheduled → open at the start, open → closed at the (possibly extended) close. */
  tick(now: number): AuctionState {
    if (this.state === "scheduled" && now >= this.startsAt) { this.state = "open"; this.events.push({ at: now, type: "opened", closesAt: this.closesAt }); }
    if (this.state === "open" && now >= this.closesAt) {
      this.state = "closed";
      const b = this.best();
      this.events.push({ at: now, type: "closed", vendor: b?.vendor, priceInr: b?.priceInr });
    }
    return this.state;
  }

  bid(vendor: string, priceInr: number, now: number): Bid {
    if (!auctionModule.enabled) throw new Error("the auction module is switched off");
    if (this.tick(now) !== "open") throw new Error(`the auction is ${this.state}`);
    if (!this.qualified.has(vendor)) throw new Error(`${vendor} is not qualified for this auction`);
    if (!(priceInr > 0)) throw new Error("price must be positive");
    const best = this.best();
    if (best && priceInr > best.priceInr - this.rules.minStepInr) throw new Error(`a bid must be at least ₹${this.rules.minStepInr} below the best price ₹${best.priceInr}`);
    const b = { vendor, priceInr, at: now };
    this.bids.push(b);
    this.events.push({ at: now, type: "bid", vendor, priceInr });
    if (this.closesAt - now <= this.rules.extendWithinMs) {
      this.closesAt = now + this.rules.extendByMs;
      this.events.push({ at: now, type: "extended", closesAt: this.closesAt });
    }
    return b;
  }

  cancel(now: number): void {
    if (this.state === "closed") throw new Error("a closed auction cannot be cancelled");
    this.state = "cancelled"; this.events.push({ at: now, type: "cancelled" });
  }

  /** The result once closed: the lowest bid wins, unless it is above the reserve price. */
  result(): { winner?: string; priceInr?: number; reason: string } {
    if (this.state !== "closed") return { reason: `the auction is ${this.state}` };
    const b = this.best();
    if (!b) return { reason: "no bids" };
    if (this.rules.reservePriceInr !== undefined && b.priceInr > this.rules.reservePriceInr) return { reason: `best price ₹${b.priceInr} is above the reserve ₹${this.rules.reservePriceInr}` };
    return { winner: b.vendor, priceInr: b.priceInr, reason: "lowest bid" };
  }
}
