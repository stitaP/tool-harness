/**
 * US0176: take payments by direct UPI into the company bank account — no payment gateway, no gateway fee.
 *
 * Owner decision (2026-11-22): orders are mostly under ₹2,000, where UPI merchant payments carry no fee, while a gateway
 * such as Razorpay charges 2% + GST. So each order gets a UPI payment link (and the same text for a QR code) with the
 * company's UPI ID, the exact amount and the order reference; the customer pays from any UPI app; payments are then
 * matched from the bank statement (src/modules/statement.ts) or marked paid by hand. Refunds are sent by the owner from
 * the bank app after a person approves them, and recorded here. The provider has the same shape as the test gateway, so
 * the shop, chatbot, bridge and refund desk work unchanged — and a gateway can be added later as another provider.
 */
import type { PaymentIntent, PaymentMethod } from "./payments.ts";

export interface UpiConfig { payee_vpa: string; payee_name: string; merchant_category_code?: string; ref_prefix: string; link_valid_hours: number; amount_match_window_hours: number }

/** A UPI ID looks like name@bank (2–256 chars before @, letters after). */
export const isVpa = (v: string): boolean => /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/.test(v);

/** Order reference with a check digit, so a mistyped reference in a bank note is caught: CC-00042-7. */
export function orderRef(prefix: string, n: number): string {
  const body = String(n).padStart(5, "0");
  const check = [...body].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0) % 10;
  return `${prefix}-${body}-${check}`;
}
export function refValid(ref: string): boolean {
  const m = /^([A-Z]+)-(\d{5})-(\d)$/.exec(ref);
  return !!m && orderRef(m[1], Number(m[2])) === ref;
}

/** The UPI deep link (NPCI linking spec): upi://pay?pa=…&pn=…&am=…&cu=INR&tn=…&tr=… */
export function upiLink(cfg: UpiConfig, ref: string, amount_paise: number, note?: string): string {
  if (!isVpa(cfg.payee_vpa)) throw new Error(`the company UPI ID is not set (payee_vpa = ${cfg.payee_vpa}); fill config/payments/upi.json first`);
  if (!Number.isInteger(amount_paise) || amount_paise <= 0) throw new Error("amount must be a positive whole number of paise");
  const q = new URLSearchParams({ pa: cfg.payee_vpa, pn: cfg.payee_name, am: (amount_paise / 100).toFixed(2), cu: "INR", tn: note ?? `Order ${ref}`, tr: ref });
  if (cfg.merchant_category_code) q.set("mc", cfg.merchant_category_code);
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}

export interface UpiPayment extends Omit<PaymentIntent, "mode"> {
  mode: "upi_direct"; ref: string; link: string; expires_at: string;
  paid_utr?: string; paid_source?: "statement" | "manual" | "paytm" | "screenshot"; refunds: { amount_paise: number; utr: string; at: string }[];
}

export class UpiDirectProvider {
  readonly mode = "upi_direct" as const;
  private payments = new Map<string, UpiPayment>();
  private byOrder = new Map<string, string>();
  private byRef = new Map<string, string>();
  private usedUtrs = new Set<string>();
  private seq = 0;
  private now: () => Date;
  readonly cfg: UpiConfig;
  constructor(cfg: UpiConfig, now: () => Date = () => new Date()) { this.cfg = cfg; this.now = now; }

  /** One payment (and link) per order; asking again returns the same one. */
  createIntent(order_id: string, amount_paise: number, method: PaymentMethod = "upi"): UpiPayment {
    const existing = this.byOrder.get(order_id);
    if (existing) return this.get(existing);
    const n = ++this.seq;
    const ref = orderRef(this.cfg.ref_prefix, n);
    const link = upiLink(this.cfg, ref, amount_paise);
    const created = this.now();
    const p: UpiPayment = { id: `upi_${ref}`, order_id, amount_paise, currency: "INR", method, status: "created", refunded_paise: 0, created_at: created.toISOString(), mode: "upi_direct",
      ref, link, expires_at: new Date(created.getTime() + this.cfg.link_valid_hours * 3_600_000).toISOString(), refunds: [] };
    this.payments.set(p.id, p); this.byOrder.set(order_id, p.id); this.byRef.set(ref, p.id);
    return this.get(p.id);
  }

  get(id: string): UpiPayment { const p = this.payments.get(id); if (!p) throw new Error(`unknown payment ${id}`); return { ...p, refunds: [...p.refunds] }; }
  byReference(ref: string): UpiPayment | undefined { const id = this.byRef.get(ref); return id ? this.get(id) : undefined; }
  pending(): UpiPayment[] { return [...this.payments.values()].filter((p) => p.status === "created").map((p) => this.get(p.id)); }

  /** Record a payment as received (from the bank statement or by hand); one bank credit (UTR) pays one order only. */
  markPaid(id: string, utr: string, source: "statement" | "manual" | "paytm" | "screenshot", amount_paise?: number): UpiPayment {
    const p = this.payments.get(id); if (!p) throw new Error(`unknown payment ${id}`);
    if (p.status !== "created") throw new Error(`payment ${id} is already ${p.status}`);
    if (!utr.trim()) throw new Error("a bank reference (UTR) is needed");
    if (this.usedUtrs.has(utr)) throw new Error(`bank reference ${utr} has already paid another order`);
    if (amount_paise !== undefined && amount_paise !== p.amount_paise) throw new Error(`received ₹${amount_paise / 100} but order ${p.order_id} is ₹${p.amount_paise / 100}`);
    p.status = "paid"; p.paid_utr = utr; p.paid_source = source; this.usedUtrs.add(utr);
    return this.get(id);
  }

  /** Record a refund the owner sent from the bank app (after a person approved it); never more than was paid. */
  refund(id: string, amount_paise: number, utr = "TODO: refund UTR"): UpiPayment {
    const p = this.payments.get(id); if (!p) throw new Error(`unknown payment ${id}`);
    if (p.status !== "paid" && p.status !== "partially_refunded") throw new Error(`only a paid payment can be refunded (${id} is ${p.status})`);
    if (!Number.isInteger(amount_paise) || amount_paise <= 0 || p.refunded_paise + amount_paise > p.amount_paise) throw new Error("refund exceeds the amount paid");
    p.refunded_paise += amount_paise; p.refunds.push({ amount_paise, utr, at: this.now().toISOString() });
    p.status = p.refunded_paise === p.amount_paise ? "refunded" : "partially_refunded";
    return this.get(id);
  }
}
