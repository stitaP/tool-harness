/**
 * One order ID, every workflow: a timeline per order and the references other teams' records carry
 * (payment, Paytm transaction, UTR, screenshot claim, delivery, tickets, refunds, messages sent).
 */
export type HubKind =
  | "placed" | "payment" | "paid" | "screenshot" | "claim_confirmed" | "claim_rejected" | "delivery" | "ticket" | "refund" | "message" | "note";
export interface HubEvent { at: string; kind: HubKind; text: string; ref?: string; by?: string; public?: boolean }

export class OrderHub {
  events = new Map<string, HubEvent[]>();
  refs = new Map<string, Record<string, string[]>>();

  add(orderId: string, kind: HubKind, text: string, opts: { ref?: string; by?: string; public?: boolean; at?: Date } = {}): HubEvent {
    if (!/^(WEB|CB|APP)-\d{5}$/.test(orderId)) throw new Error(`not an order id: ${orderId}`);
    const e: HubEvent = { at: (opts.at ?? new Date()).toISOString(), kind, text, ...(opts.ref ? { ref: opts.ref } : {}), ...(opts.by ? { by: opts.by } : {}), public: opts.public ?? true };
    const list = this.events.get(orderId) ?? [];
    list.push(e); this.events.set(orderId, list);
    if (opts.ref) this.link(orderId, kind, opts.ref);
    return e;
  }
  /** Remember that a record of another workflow belongs to this order (no duplicates). */
  link(orderId: string, kind: string, ref: string): void {
    const r = this.refs.get(orderId) ?? {};
    const k = r[kind] ?? (r[kind] = []);
    if (!k.includes(ref)) k.push(ref);
    this.refs.set(orderId, r);
  }
  timeline(orderId: string, opts: { publicOnly?: boolean } = {}): HubEvent[] {
    const l = this.events.get(orderId) ?? [];
    return (opts.publicOnly ? l.filter((e) => e.public) : l).slice().sort((a, b) => a.at.localeCompare(b.at));
  }
  linked(orderId: string): Record<string, string[]> { return structuredClone(this.refs.get(orderId) ?? {}); }
  /** Which order a reference (a UTR, a ticket id, a refund id, a Paytm txn id) belongs to. */
  orderOf(ref: string): string | undefined {
    for (const [o, r] of this.refs) for (const list of Object.values(r)) if (list.includes(ref)) return o;
    return undefined;
  }
}

/** What the customer sees as the order's stage, from the order and its linked records. */
export function customerStage(o: { status: string; fulfilment?: string }, delivery?: { status: string } | null, refund?: { status: string } | null): { step: number; label: string } {
  if (refund && /executed|refunded|paid/.test(refund.status)) return { step: 5, label: "Refunded" };
  if (o.status === "pending_payment") return { step: 1, label: "Waiting for payment" };
  if (delivery?.status === "delivered") return { step: 4, label: "Delivered" };
  if (delivery?.status === "out_for_delivery") return { step: 3, label: "Out for delivery" };
  if (delivery?.status === "failed") return { step: 3, label: "Delivery missed — we will try again" };
  if (o.fulfilment === "pickup") return { step: 2, label: "Paid — ready for pickup soon" };
  return { step: 2, label: "Paid — being packed" };
}
