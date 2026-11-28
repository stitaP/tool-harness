/**
 * US0191 / US0192: the chatbot's tool calls start the matching business workflows.
 *
 * Owner requirement: "a chatbot captures all orders and refunds … workflows that the chatbot starts or triggers (for
 * example an order or refund captured in chat starts the matching CRM and ERP workflow)". The small open-source LLM only
 * produces tool calls (OpenAI-style, as llama.cpp / the harness serve them); this module validates each call and starts:
 *   capture_order  → a captured order pending payment + a payment intent on the company's own gateway + CRM "customer"
 *                    and ERP "draft sales order" workflow events (the paid order then goes through the bridge, US0174)
 *   capture_refund → a refund request pending a person's approval (US0175) + a CRM support case; nothing is paid back
 * Dashboard counts (captured orders, pending refunds) come from `metrics()`.
 * TODO_OWNER: which small open-source LLM and hardware run the chatbot (see docs/epics/E6.md).
 */
import { validateOrderIntake, type OrderIntake } from "../../../packages/chatbot/src/schemas/order-intake.ts";
import { APPROVED_SKUS } from "../../../src/catalog.ts";
import { TestGateway, type PaymentProvider } from "../../../src/modules/payments.ts";
import { RefundDesk, type PaidOrderInfo, type RefundRequest } from "../../../services/orders/src/refund-intake.ts";

export interface ToolCall { id?: string; function: { name: string; arguments: string } }
export interface CapturedOrder { order_id: string; intake: OrderIntake; amount_paise: number; payment_id: string; status: "pending_payment" | "paid"; source: "chatbot" }
export interface WorkflowEvent { at: string; system: "crm" | "erp"; type: string; ref: string }

export class ChatbotWorkflow {
  readonly orders: CapturedOrder[] = [];
  readonly events: WorkflowEvent[] = [];
  readonly gateway: PaymentProvider;
  readonly refunds: RefundDesk;
  refundApprovalRequired = true;   // US0192: the approval step (switching it off is refused; see disableApproval)
  private seq = 0;
  private now: () => Date;
  constructor(now: () => Date = () => new Date(), gateway: PaymentProvider = new TestGateway(now)) { this.now = now; this.gateway = gateway; this.refunds = new RefundDesk(gateway); }

  /** Handle one tool call from the LLM; returns what the bot may tell the customer (or why it was refused). */
  handle(call: ToolCall, session_id: string): { ok: boolean; reply: string; ref?: string; errors?: string[] } {
    let args: Record<string, unknown>;
    try { args = JSON.parse(call.function.arguments || "{}"); } catch { return { ok: false, reply: "Sorry, I could not read that request.", errors: ["arguments are not JSON"] }; }
    if (call.function.name === "capture_order") return this.captureOrder(args, session_id);
    if (call.function.name === "capture_refund") return this.captureRefund(args, session_id);
    return { ok: false, reply: "I can only take cookie orders and refund requests.", errors: [`unknown tool ${call.function.name}`] };
  }

  private captureOrder(args: Record<string, unknown>, session_id: string) {
    const v = validateOrderIntake(args, session_id);
    if (!v.ok) return { ok: false, reply: "I need a few more details before I can take the order.", errors: v.errors };
    const sku = APPROVED_SKUS.find((s) => s.id === v.intake.sku)!;
    const order_id = `CB-${String(++this.seq).padStart(5, "0")}`;
    const amount = sku.mrpInr * 100 * v.intake.quantity;
    const pi = this.gateway.createIntent(order_id, amount, "upi");
    this.orders.push({ order_id, intake: v.intake, amount_paise: amount, payment_id: pi.id, status: "pending_payment", source: "chatbot" });
    this.emit("crm", "customer.upsert", v.intake.phone);
    this.emit("erp", "sales_order.draft", order_id);
    const link = (pi as { link?: string }).link;
    return { ok: true, ref: order_id, reply: `Order ${order_id}: ${v.intake.quantity} × ${sku.name}, ₹${amount / 100} (GST included). Pay by UPI to confirm${link ? `: ${link}` : "."}` };
  }

  /** The gateway reported the payment: the order is paid and ready for the bridge (US0174). */
  markPaid(order_id: string): CapturedOrder {
    const o = this.orders.find((x) => x.order_id === order_id); if (!o) throw new Error(`unknown order ${order_id}`);
    if (this.gateway.get(o.payment_id).status !== "paid") throw new Error(`payment for ${order_id} is not paid`);
    o.status = "paid"; this.emit("erp", "sales_order.ready", order_id);
    return { ...o };
  }

  private captureRefund(args: Record<string, unknown>, session_id: string) {
    const o = this.orders.find((x) => x.order_id === args.order_id && x.status === "paid");
    const info: PaidOrderInfo | undefined = o ? { order_id: o.order_id, payment_id: o.payment_id, lines: [{ sku: o.intake.sku, quantity: o.intake.quantity }] } : undefined;
    const r = this.refunds.capture(args as never, info, session_id, this.now());
    if ("errors" in r) return { ok: false, reply: "I could not find a paid order matching that request.", errors: r.errors };
    this.emit("crm", "support_case.open", r.id);
    this.emit("erp", "refund.pending_approval", r.id);
    return { ok: true, ref: r.id, reply: `Refund request ${r.id} is recorded. A person will review it; no money moves until it is approved.` };
  }

  /** US0192: a person approves (then the money goes back through the gateway) or rejects. */
  decideRefund(id: string, decision: "approved" | "rejected", by: string, note = "", refundRef?: string): RefundRequest {
    const r = this.refunds.decide(id, decision, by, note);
    this.emit("erp", `refund.${decision}`, id);
    if (decision !== "approved") return r;
    // direct UPI: the owner sends the money from the bank app, so the refund is recorded once its UTR is given
    if (this.gateway.mode === "upi_direct" && !refundRef) return r;
    const done = this.refunds.execute(id, refundRef); this.emit("erp", "refund.paid", id); return done;
  }

  /** The approval step cannot be switched off while refunds are captured by the chatbot (owner rule). */
  disableApproval(): never { throw new Error("refund approval cannot be disabled: refunds captured in chat always wait for a person"); }

  metrics(): { captured_orders: number; paid_orders: number; pending_refunds: number; refunded_paise: number } {
    return { captured_orders: this.orders.length, paid_orders: this.orders.filter((o) => o.status === "paid").length,
      pending_refunds: this.refunds.pending().length, refunded_paise: this.refunds.queue.filter((r) => r.status === "refunded").reduce((a, r) => a + r.amount_paise, 0) };
  }

  private emit(system: "crm" | "erp", type: string, ref: string): void { this.events.push({ at: this.now().toISOString(), system, type, ref }); }
}
