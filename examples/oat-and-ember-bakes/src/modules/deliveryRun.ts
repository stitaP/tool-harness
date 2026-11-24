/**
 * US0203: proof of delivery. A paid delivery order is packed with a 4-digit delivery code that only the customer is
 * given; the driver starts the delivery and asks for the code at the door. Three wrong codes stop the delivery until the
 * driver calls the customer. A delivery that fails gets a reason and can be tried again. The code is never returned.
 */
export type DeliveryStatus = "packed" | "out_for_delivery" | "delivered" | "failed" | "needs_call";
export interface Delivery {
  order_id: string; customer: string; phone: string; address: string; packs: number;
  status: DeliveryStatus; van?: string; tries: number; reason?: string; history: { status: string; at: string }[];
}
export const MAX_WRONG_CODES = 3;

const copy = (d: Delivery): Delivery => ({ ...d, history: d.history.map((h) => ({ ...h })) });

export class DeliveryBook {
  private items = new Map<string, Delivery>();
  private codes = new Map<string, string>();

  add(d: { order_id: string; customer: string; phone: string; address: string; packs: number }, otp: string, now: Date): Delivery {
    if (!/^\d{4}$/.test(String(otp))) throw new Error("the delivery code must be exactly 4 digits");
    if (!String(d.order_id ?? "").trim()) throw new Error("order_id is required");
    if (this.items.has(d.order_id)) throw new Error(`${d.order_id} is already in the delivery book`);
    if (!(d.packs > 0)) throw new Error("packs must be at least 1");
    const item: Delivery = { order_id: d.order_id, customer: d.customer, phone: d.phone, address: d.address, packs: d.packs, status: "packed", tries: 0, history: [] };
    this.move(item, "packed", now);
    this.items.set(d.order_id, item); this.codes.set(d.order_id, String(otp));
    return copy(item);
  }

  dispatch(order_id: string, van: string, now: Date): Delivery {
    const d = this.need(order_id);
    if (d.status !== "packed") throw new Error(`${order_id} is ${d.status}, not packed`);
    if (!String(van ?? "").trim()) throw new Error("choose the van");
    d.van = van.trim(); this.move(d, "out_for_delivery", now);
    return copy(d);
  }

  deliver(order_id: string, otp: string, now: Date): Delivery {
    const d = this.need(order_id);
    if (d.status !== "out_for_delivery") throw new Error(`${order_id} is ${d.status}, not out for delivery`);
    if (String(otp ?? "").trim() !== this.codes.get(order_id)) {
      d.tries++;
      if (d.tries >= MAX_WRONG_CODES) { this.move(d, "needs_call", now); throw new Error(`wrong code — ${MAX_WRONG_CODES} wrong codes: call the customer`); }
      throw new Error("wrong code");
    }
    delete d.reason; this.move(d, "delivered", now);
    return copy(d);
  }

  fail(order_id: string, reason: string, now: Date): Delivery {
    const d = this.need(order_id);
    if (d.status !== "out_for_delivery") throw new Error(`${order_id} is ${d.status}, not out for delivery`);
    if (!String(reason ?? "").trim()) throw new Error("say why it was not delivered");
    d.reason = reason.trim(); this.move(d, "failed", now);
    return copy(d);
  }

  retry(order_id: string, now: Date): Delivery {
    const d = this.need(order_id);
    if (d.status !== "failed" && d.status !== "needs_call") throw new Error(`${order_id} is ${d.status}; only failed deliveries are tried again`);
    d.tries = 0; this.move(d, "packed", now);
    return copy(d);
  }

  list(): Delivery[] { return [...this.items.values()].map(copy); }
  get(order_id: string): Delivery { return copy(this.need(order_id)); }

  private move(d: Delivery, status: DeliveryStatus, now: Date) { d.status = status; d.history.push({ status, at: now.toISOString() }); }
  private need(order_id: string): Delivery { const d = this.items.get(order_id); if (!d) throw new Error(`unknown delivery ${order_id}`); return d; }
}
