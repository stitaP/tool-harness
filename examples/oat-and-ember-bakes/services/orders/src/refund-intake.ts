/**
 * US0175: refunds the chatbot captures wait for a person's approval before any money goes back.
 *
 * A capture_refund tool call becomes a refund request routed to the support queue (CRM). It never creates an order and
 * never moves money. Only after a person approves it does `execute` call the company's own gateway (US01525) to refund,
 * and never more than was paid. With direct UPI (US0176) the owner sends the refund from the bank app and records its UTR.
 * Refund policy thresholds are TODO_OWNER.
 */
import { APPROVED_SKUS } from "../../../src/catalog.ts";
import type { PaymentProvider } from "../../../src/modules/payments.ts";

export type RefundStatus = "pending_approval" | "approved" | "rejected" | "refunded";
export interface RefundRequest {
  id: string; order_id: string; payment_id: string; sku?: string; quantity?: number; reason: string; amount_paise: number;
  status: RefundStatus; session_id: string; created_at: string; decided_by?: string; decision_note?: string;
}
export interface PaidOrderInfo { order_id: string; payment_id: string; lines: { sku: string; quantity: number }[] }

export class RefundDesk {
  readonly queue: RefundRequest[] = [];   // the CRM support queue
  private seq = 0;
  private gateway: PaymentProvider;
  constructor(gateway: PaymentProvider) { this.gateway = gateway; }

  /** From a capture_refund tool call: a request pending approval (or the problems). Creates no order, moves no money. */
  capture(args: { order_id?: string; sku?: string; quantity?: number; reason?: string }, order: PaidOrderInfo | undefined, session_id: string, now: Date): RefundRequest | { errors: string[] } {
    const e: string[] = [];
    if (!order || order.order_id !== args.order_id) e.push(`no paid order ${args.order_id ?? "(none)"} found`);
    if (!args.reason || args.reason.trim().length < 3) e.push("a reason is required");
    const line = args.sku ? order?.lines.find((l) => l.sku === args.sku) : undefined;
    if (args.sku && !line) e.push(`${args.sku} is not in order ${args.order_id}`);
    const qty = args.quantity ?? line?.quantity;
    if (line && qty !== undefined && qty > line.quantity) e.push("cannot refund more packs than were ordered");
    if (e.length || !order) return { errors: e };
    const price = (sku: string) => (APPROVED_SKUS.find((s) => s.id === sku)?.mrpInr ?? 0) * 100;
    const amount = args.sku ? price(args.sku) * (qty ?? 1) : order.lines.reduce((a, l) => a + price(l.sku) * l.quantity, 0);
    const r: RefundRequest = { id: `RF-${String(++this.seq).padStart(5, "0")}`, order_id: order.order_id, payment_id: order.payment_id, ...(args.sku ? { sku: args.sku, quantity: qty } : {}),
      reason: args.reason!.trim(), amount_paise: amount, status: "pending_approval", session_id, created_at: now.toISOString() };
    this.queue.push(r);
    return { ...r };
  }

  decide(id: string, decision: "approved" | "rejected", by: string, note = ""): RefundRequest {
    const r = this.find(id);
    if (r.status !== "pending_approval") throw new Error(`${id} is already ${r.status}`);
    if (!by.trim()) throw new Error("the approver must be named");
    Object.assign(r, { status: decision, decided_by: by, decision_note: note });
    return { ...r };
  }

  /** Return the money — only for an approved request. With direct UPI the owner sends it from the bank app and gives its UTR. */
  execute(id: string, ref?: string): RefundRequest {
    const r = this.find(id);
    if (r.status !== "approved") throw new Error(`refund ${id} is ${r.status}: it needs a person's approval first`);
    if (this.gateway.mode === "upi_direct" && !ref) throw new Error("direct UPI: send the refund from the bank app, then record it with its UTR");
    this.gateway.refund(r.payment_id, r.amount_paise, ref);
    r.status = "refunded";
    return { ...r };
  }

  pending(): RefundRequest[] { return this.queue.filter((r) => r.status === "pending_approval").map((r) => ({ ...r })); }
  private find(id: string): RefundRequest { const r = this.queue.find((x) => x.id === id); if (!r) throw new Error(`unknown refund ${id}`); return r; }
}
