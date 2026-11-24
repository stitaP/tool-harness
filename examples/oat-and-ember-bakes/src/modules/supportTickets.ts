/**
 * US0202: the customer support desk. A ticket is opened from a call, chat, email or walk-in, assigned to an agent,
 * answered, and resolved with a note (or reopened). Every ticket must get its first reply within 4 hours; `overdue`
 * lists the ones that missed it, for the support team's red badge.
 */
export interface TicketMessage { by: string; text: string; at: string }
export interface Ticket {
  id: string; customer: string; phone?: string; subject: string; channel: "chat" | "phone" | "email" | "walk-in" | "app"; order_id?: string;
  status: "open" | "in_progress" | "resolved"; agent?: string; messages: TicketMessage[];
  createdAt: string; firstResponseDue: string; firstResponseAt?: string; resolution?: string;
}
export const FIRST_RESPONSE_HOURS = 4;
const CHANNELS = ["chat", "phone", "email", "walk-in", "app"];

const copy = (t: Ticket): Ticket => ({ ...t, messages: t.messages.map((m) => ({ ...m })) });

export class TicketDesk {
  private tickets = new Map<string, Ticket>();
  private seq = 0;

  open(t: { customer: string; phone?: string; subject: string; channel: Ticket["channel"]; order_id?: string }, now: Date): Ticket {
    if (!String(t.customer ?? "").trim()) throw new Error("the customer's name is required");
    if (!String(t.subject ?? "").trim()) throw new Error("a subject is required");
    if (!CHANNELS.includes(t.channel)) throw new Error(`channel must be one of ${CHANNELS.join(", ")}`);
    const id = `T-${String(++this.seq).padStart(5, "0")}`;
    const ticket: Ticket = { id, customer: t.customer.trim(), subject: t.subject.trim(), channel: t.channel, status: "open", messages: [],
      createdAt: now.toISOString(), firstResponseDue: new Date(now.getTime() + FIRST_RESPONSE_HOURS * 3_600_000).toISOString(),
      ...(t.phone ? { phone: t.phone } : {}), ...(t.order_id ? { order_id: t.order_id } : {}) };
    this.tickets.set(id, ticket);
    return copy(ticket);
  }

  assign(id: string, agent: string): Ticket {
    const t = this.need(id);
    if (t.status === "resolved") throw new Error(`${id} is resolved; reopen it first`);
    if (!String(agent ?? "").trim()) throw new Error("an agent is required");
    t.agent = agent.trim(); t.status = "in_progress";
    return copy(t);
  }

  reply(id: string, by: string, text: string, now: Date): Ticket {
    const t = this.need(id);
    if (t.status === "resolved") throw new Error(`${id} is resolved; reopen it first`);
    if (!String(text ?? "").trim()) throw new Error("a reply needs text");
    t.messages.push({ by, text: text.trim(), at: now.toISOString() });
    t.firstResponseAt ??= now.toISOString();
    return copy(t);
  }

  resolve(id: string, note: string, now: Date): Ticket {
    const t = this.need(id);
    if (!String(note ?? "").trim()) throw new Error("a resolution note is required");
    if (t.status === "resolved") throw new Error(`${id} is already resolved`);
    t.status = "resolved"; t.resolution = note.trim();
    t.messages.push({ by: t.agent ?? "support", text: `Resolved: ${note.trim()}`, at: now.toISOString() });
    return copy(t);
  }

  reopen(id: string, now: Date): Ticket {
    const t = this.need(id);
    if (t.status !== "resolved") throw new Error(`${id} is not resolved`);
    t.status = "open"; delete t.resolution;
    t.messages.push({ by: "system", text: "Reopened", at: now.toISOString() });
    return copy(t);
  }

  list(): Ticket[] { return [...this.tickets.values()].map(copy); }
  get(id: string): Ticket { return copy(this.need(id)); }

  /** Open or in-progress tickets that have had no reply yet and are past their first-reply deadline. */
  overdue(now: Date): Ticket[] {
    return [...this.tickets.values()].filter((t) => t.status !== "resolved" && !t.firstResponseAt && Date.parse(t.firstResponseDue) < now.getTime()).map(copy);
  }

  private need(id: string): Ticket { const t = this.tickets.get(id); if (!t) throw new Error(`unknown ticket ${id}`); return t; }
}
