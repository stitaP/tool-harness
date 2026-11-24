/**
 * US0174: a paid shop order becomes an ERPNext Sales Order, so production planning can start.
 *
 * The mapping comes from services/bridges/mapping.json. Only a PAID order passes (the payment status comes from the
 * company's own gateway, US01525); an unpaid or failed one creates nothing. Each order is bridged once (retries are safe).
 * ERPNext is not running here (no Docker): the bridge returns the Sales Order document it would post.
 */
import { APPROVED_SKUS } from "../../src/catalog.ts";
import type { PaymentIntent } from "../../src/modules/payments.ts";

export interface ShopOrder {
  id: string; created_at: string; customer: { name: string; phone: string };
  fulfilment: "delivery" | "pickup"; pincode?: string; lines: { sku: string; quantity: number }[];
}
export interface Mapping { erpnext: { doctype: string; company: string; price_list: string; warehouse: string }; delivery_days: Record<string, number>; only_when_paid: boolean }
export interface SalesOrder {
  doctype: string; company: string; customer_name: string; contact_mobile: string; selling_price_list: string; transaction_date: string;
  delivery_date: string; po_no: string; items: { item_code: string; item_name: string; qty: number; rate: number; amount: number; warehouse: string }[];
  taxes_included: true; grand_total: number; custom_payment_ref: string;
}

export class Bridge {
  private done = new Set<string>();
  private mapping: Mapping;
  constructor(mapping: Mapping) { this.mapping = mapping; }

  /** The Sales Order for a paid order; null when the order is not paid or was already bridged. */
  toSalesOrder(order: ShopOrder, payment: PaymentIntent | undefined): SalesOrder | null {
    if (this.mapping.only_when_paid && payment?.status !== "paid") return null;
    if (payment && payment.order_id !== order.id) throw new Error(`payment ${payment.id} belongs to ${payment.order_id}, not ${order.id}`);
    if (this.done.has(order.id)) return null;
    const items = order.lines.map((l) => {
      const sku = APPROVED_SKUS.find((s) => s.id === l.sku);
      if (!sku) throw new Error(`unknown SKU ${l.sku} in order ${order.id}`);
      return { item_code: sku.id, item_name: sku.name, qty: l.quantity, rate: sku.mrpInr, amount: sku.mrpInr * l.quantity, warehouse: this.mapping.erpnext.warehouse };
    });
    const total = items.reduce((a, i) => a + i.amount, 0);
    if (payment && payment.amount_paise !== total * 100) throw new Error(`paid ₹${payment.amount_paise / 100} but the order totals ₹${total}`);
    const day = order.created_at.slice(0, 10);
    const delivery = new Date(`${day}T00:00:00Z`); delivery.setUTCDate(delivery.getUTCDate() + (this.mapping.delivery_days[order.fulfilment] ?? 2));
    this.done.add(order.id);
    return { doctype: this.mapping.erpnext.doctype, company: this.mapping.erpnext.company, customer_name: order.customer.name, contact_mobile: order.customer.phone,
      selling_price_list: this.mapping.erpnext.price_list, transaction_date: day, delivery_date: delivery.toISOString().slice(0, 10), po_no: order.id,
      items, taxes_included: true, grand_total: total, custom_payment_ref: payment?.id ?? "" };
  }
}
