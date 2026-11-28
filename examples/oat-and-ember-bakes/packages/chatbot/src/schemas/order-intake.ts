/**
 * US0171: what the chatbot must capture for an order, and the boundary of what it may do.
 *
 * Owner requirement: a chatbot captures all orders and refunds, running on a small open-source LLM with tool calls into
 * the order system. The model only fills these tool calls; the harness validates them against the owner catalog.
 * Boundaries: the bot never sets a price (prices come from src/catalog.ts), never marks anything paid, and never returns
 * money — refunds are captured for a person to approve (US0175 / US0192).
 */
import { APPROVED_SKUS } from "../../../../src/catalog.ts";

export interface OrderIntake {
  session_id: string;
  sku: string;              // SKU-001 … SKU-006 (the catalog's ids)
  quantity: number;         // packs, 1–50
  fulfilment: "delivery" | "pickup";
  pincode?: string;         // 6 digits, needed for delivery
  customer_name: string;
  phone: string;            // Indian mobile, 10 digits starting 6–9
}

/** The tools the LLM may call (OpenAI-style function schemas); prices and payment are deliberately absent. */
export const CHATBOT_TOOLS = [
  { type: "function", function: { name: "capture_order", description: "Record a cookie order the customer asked for. Do not quote or change prices.",
    parameters: { type: "object", additionalProperties: false, required: ["sku", "quantity", "fulfilment", "customer_name", "phone"],
      properties: { sku: { type: "string", enum: APPROVED_SKUS.map((s) => s.id) }, quantity: { type: "integer", minimum: 1, maximum: 50 },
        fulfilment: { type: "string", enum: ["delivery", "pickup"] }, pincode: { type: "string", pattern: "^[1-9][0-9]{5}$" },
        customer_name: { type: "string", minLength: 2 }, phone: { type: "string", pattern: "^[6-9][0-9]{9}$" } } } } },
  { type: "function", function: { name: "capture_refund", description: "Record a refund request for a paid order. It waits for a person to approve; you never return money.",
    parameters: { type: "object", additionalProperties: false, required: ["order_id", "reason"],
      properties: { order_id: { type: "string" }, sku: { type: "string", enum: APPROVED_SKUS.map((s) => s.id) }, reason: { type: "string", minLength: 3 }, quantity: { type: "integer", minimum: 1 } } } } },
] as const;

export const FORBIDDEN_FIELDS = ["price", "amount", "amount_paise", "discount", "paid", "status", "refund_now"];

/** Validate a capture_order call; returns the intake or the problems (a model that oversteps is refused, not trusted). */
export function validateOrderIntake(args: Record<string, unknown>, session_id: string): { ok: true; intake: OrderIntake } | { ok: false; errors: string[] } {
  const e: string[] = [];
  for (const f of FORBIDDEN_FIELDS) if (f in args) e.push(`the chatbot may not set ${f}`);
  const sku = String(args.sku ?? "");
  if (!APPROVED_SKUS.some((s) => s.id === sku)) e.push(`unknown cookie ${sku || "(none)"}; use one of ${APPROVED_SKUS.map((s) => s.id).join(", ")}`);
  const q = Number(args.quantity);
  if (!Number.isInteger(q) || q < 1 || q > 50) e.push("quantity must be a whole number from 1 to 50");
  const ful = args.fulfilment;
  if (ful !== "delivery" && ful !== "pickup") e.push("fulfilment must be delivery or pickup");
  const pin = args.pincode === undefined ? undefined : String(args.pincode);
  if (ful === "delivery" && !/^[1-9][0-9]{5}$/.test(pin ?? "")) e.push("delivery needs a 6-digit pincode");
  const name = String(args.customer_name ?? "").trim();
  if (name.length < 2) e.push("customer_name is required");
  const phone = String(args.phone ?? "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  if (!/^[6-9][0-9]{9}$/.test(phone)) e.push("phone must be a 10-digit Indian mobile number");
  if (!session_id) e.push("session_id is required");
  if (e.length) return { ok: false, errors: e };
  return { ok: true, intake: { session_id, sku, quantity: q, fulfilment: ful as "delivery" | "pickup", ...(pin ? { pincode: pin } : {}), customer_name: name, phone } };
}
