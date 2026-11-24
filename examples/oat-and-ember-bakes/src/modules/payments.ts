/**
 * US01525: the company's own payment system ("create my own Razorpay"), test mode only.
 *
 * Owner requirement: the company's own payment system instead of Razorpay. Until the owner confirms the licence position
 * and the bank's UPI set-up (docs/payments/licence-status.md), everything runs locally in test mode: no real money moves,
 * which also follows the owner's rule "no live payments until deployment is approved".
 *
 *  - readiness: the checklist that must be all "done" before the in-house gateway may go live
 *  - TestGateway: an in-house, in-memory gateway with UPI-style payment intents, confirmation, refunds and an event log,
 *    so the shop, the order bridge and the refund workflow can be built and tested against it
 */

export type ItemStatus = "done" | "pending" | "blocked";
export interface ReadinessItem { id: string; label: string; status: ItemStatus; owner_input: boolean; note: string }

/** Everything that must be true before live payments; owner inputs start as pending (TODO_OWNER). */
export const READINESS: readonly ReadinessItem[] = [
  { id: "licence", label: "Bank/CA confirm the company collects only its own sales by direct UPI (no payment aggregator, so no RBI PA authorisation)", status: "pending", owner_input: true, note: "TODO_OWNER: confirm with the bank or CA (see licence-status.md); owner chose direct UPI on 2026-11-22" },
  { id: "bank_upi", label: "Business current account with a merchant UPI ID / QR; the UPI ID set in config/payments/upi.json", status: "pending", owner_input: true, note: "TODO_OWNER: the company's merchant UPI ID" },
  { id: "reconciliation", label: "Daily settlement reconciliation against ERPNext sales orders", status: "pending", owner_input: false, note: "built with the order bridge (US0174)" },
  { id: "refunds", label: "Refunds need a person's approval before money is returned", status: "pending", owner_input: false, note: "refund workflow (US0175 / US0192)" },
  { id: "security", label: "Card data never stored; UPI and net banking only, through the bank", status: "done", owner_input: false, note: "the test gateway keeps no card numbers" },
  { id: "deployment", label: "Owner approves deployment (local only until then)", status: "pending", owner_input: true, note: "owner rule: localhost and test data first" },
];

/** Live payments are allowed only when every readiness item is done. */
export function canGoLive(items: readonly ReadinessItem[] = READINESS): { live: boolean; missing: string[] } {
  const missing = items.filter((i) => i.status !== "done").map((i) => i.id);
  return { live: missing.length === 0, missing };
}

export type PaymentMethod = "upi" | "netbanking";
export type IntentStatus = "created" | "paid" | "failed" | "refunded" | "partially_refunded";
export interface PaymentIntent {
  id: string; order_id: string; amount_paise: number; currency: "INR"; method: PaymentMethod;
  status: IntentStatus; refunded_paise: number; created_at: string; mode: "test" | "upi_direct";
}
/** What the shop, chatbot, bridge and refund desk need from any payment provider (test gateway, direct UPI, a gateway later). */
export interface PaymentProvider {
  readonly mode: PaymentIntent["mode"];
  createIntent(order_id: string, amount_paise: number, method?: PaymentMethod): PaymentIntent;
  get(id: string): PaymentIntent;
  refund(id: string, amount_paise: number, ref?: string): PaymentIntent;
}
export interface GatewayEvent { at: string; type: "intent.created" | "payment.paid" | "payment.failed" | "refund.created"; intent_id: string; amount_paise: number }

/** The in-house gateway in test mode. Amounts are in paise (₹1 = 100 paise) so no rounding errors creep in. */
export class TestGateway {
  readonly mode = "test" as const;
  private intents = new Map<string, PaymentIntent>();
  private byOrder = new Map<string, string>();
  readonly events: GatewayEvent[] = [];
  private seq = 0;
  private now: () => Date;
  constructor(now: () => Date = () => new Date()) { this.now = now; }

  /** One intent per order: asking again for the same order returns the same intent (safe to retry). */
  createIntent(order_id: string, amount_paise: number, method: PaymentMethod = "upi"): PaymentIntent {
    if (!Number.isInteger(amount_paise) || amount_paise <= 0) throw new Error("amount must be a positive whole number of paise");
    const existing = this.byOrder.get(order_id);
    if (existing) return this.get(existing);
    const id = `pi_test_${String(++this.seq).padStart(6, "0")}`;
    const intent: PaymentIntent = { id, order_id, amount_paise, currency: "INR", method, status: "created", refunded_paise: 0, created_at: this.now().toISOString(), mode: "test" };
    this.intents.set(id, intent); this.byOrder.set(order_id, id);
    this.log("intent.created", id, amount_paise);
    return { ...intent };
  }

  get(id: string): PaymentIntent {
    const i = this.intents.get(id); if (!i) throw new Error(`unknown payment ${id}`);
    return { ...i };
  }

  /** Test-mode confirmation: "success@upi" pays, "failure@upi" fails (like a bank test VPA). */
  confirm(id: string, test_vpa: "success@upi" | "failure@upi"): PaymentIntent {
    const i = this.intents.get(id); if (!i) throw new Error(`unknown payment ${id}`);
    if (i.status !== "created") throw new Error(`payment ${id} is already ${i.status}`);
    i.status = test_vpa === "success@upi" ? "paid" : "failed";
    this.log(i.status === "paid" ? "payment.paid" : "payment.failed", id, i.amount_paise);
    return { ...i };
  }

  /** Refund part or all of a paid payment; never more than was paid. Approval happens before this call (refund workflow). */
  refund(id: string, amount_paise: number): PaymentIntent {
    const i = this.intents.get(id); if (!i) throw new Error(`unknown payment ${id}`);
    if (i.status !== "paid" && i.status !== "partially_refunded") throw new Error(`only a paid payment can be refunded (${id} is ${i.status})`);
    if (!Number.isInteger(amount_paise) || amount_paise <= 0 || i.refunded_paise + amount_paise > i.amount_paise) throw new Error("refund exceeds the amount paid");
    i.refunded_paise += amount_paise;
    i.status = i.refunded_paise === i.amount_paise ? "refunded" : "partially_refunded";
    this.log("refund.created", id, amount_paise);
    return { ...i };
  }

  private log(type: GatewayEvent["type"], intent_id: string, amount_paise: number): void {
    this.events.push({ at: this.now().toISOString(), type, intent_id, amount_paise });
  }
}

/** Rupees to paise: 220 → 22000. */
export const toPaise = (rupees: number): number => Math.round(rupees * 100);
