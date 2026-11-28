/**
 * US01517: customer support channel capture.
 *
 * Plain TypeScript module (the project has no UI framework, so no JSX and no
 * React import here — `tsc --noEmit` must keep passing).
 * The logic lives here and is re-exported by src/components/SupportContact.tsx.
 */

/** Support email owner-approved by the owner (Oat & Ember Bakes owner data, 2026-11-18). */
export const SUPPORT_EMAIL = "hello@oatandember.in";

/** Support phone owner-approved by the owner (+91 90000 12345). */
export const SUPPORT_PHONE = "+91 90000 12345";

export interface SupportContact {
  email?: string;
  phone?: string;
}

export interface SupportTicket {
  id: string;
  customer: SupportContact;
  channel: "email" | "phone" | "chat";
  created_at: string;
}

export interface SupportTicketInput {
  customer_email?: string;
  customer_phone?: string;
  channel?: SupportTicket["channel"];
}

export interface SupportTicketResult {
  ok: boolean;
  ticket?: SupportTicket;
  errors: string[];
}

export const SUPPORT_ROUTING_QUEUE = "support";

/** Validate a customer support contact captured with a ticket. */
export function validateSupportContact(contact: SupportContact): string[] {
  const errors: string[] = [];
  const email = (contact.email ?? "").trim();
  const phone = (contact.phone ?? "").trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push("invalid support email");
  if (phone && !/^\+?[0-9][0-9 ()-]{6,}$/.test(phone)) errors.push("invalid support phone");
  return errors;
}

/** Capture a support ticket with its customer contact; route it to the support queue. */
export function captureSupportTicket(input: SupportTicketInput, now: Date = new Date()): SupportTicketResult {
  const errors = validateSupportContact({ email: input.customer_email, phone: input.customer_phone });
  if (errors.length) return { ok: false, errors };
  const ticket: SupportTicket = {
    id: `SUP-${String(now.getTime()).slice(-6)}`,
    customer: { email: input.customer_email?.trim() || undefined, phone: input.customer_phone?.trim() || undefined },
    channel: input.channel ?? "email",
    created_at: now.toISOString(),
  };
  return { ok: true, ticket, errors: [] };
}

/** Which support queue a ticket lands in: every ticket goes to the owner's support queue (one queue for now). */
export function supportQueueFor(ticket: SupportTicket): string {
  if (!ticket.customer.email && !ticket.customer.phone) throw new Error(`ticket ${ticket.id} has no customer contact`);
  return SUPPORT_ROUTING_QUEUE;
}
