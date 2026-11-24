/**
 * Order updates to customers on free channels first.
 *
 * - telegram  FREE. A bot (from @BotFather). The customer taps "Get updates on Telegram" (t.me/<bot>?start=<code>); the bot
 *             learns their chat and sends every update. No per-message charge. Env TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_NAME.
 * - email     FREE with the company mailbox (SMTP). Sent by an outbox worker; here it is queued in the outbox.
 * - in-app    FREE. The order page and the installed app show every update (the outbox is its feed).
 * - whatsapp  NOT free: Meta charges per delivered template message (utility about ₹0.12–0.15 in India, Nov 2026), even
 *             inside the 24-hour window. Off unless WHATSAPP_TOKEN + WHATSAPP_PHONE_ID are set and the owner turns it on.
 *             The free WhatsApp option is the customer starting the chat (wa.me link) and staff answering from the app.
 * SMS costs money in India and is not used.
 */
export type Channel = "telegram" | "email" | "inapp" | "whatsapp";
export interface Msg { at: string; order_id: string; channel: Channel; to: string; text: string; status: "sent" | "queued" | "failed" | "skipped"; error?: string }
export interface Contact { order_id: string; phone?: string; email?: string; telegramChat?: string; whatsapp?: boolean }
export interface NotifyCfg { telegramToken?: string; telegramBot?: string; telegramApi?: string; whatsappToken?: string; whatsappPhoneId?: string; whatsappOn?: boolean; whatsappApi?: string; shopUrl?: string }

export function notifyCfgFromEnv(env: Record<string, string | undefined> = process.env): NotifyCfg {
  return {
    telegramToken: env.TELEGRAM_BOT_TOKEN || undefined, telegramBot: env.TELEGRAM_BOT_NAME || undefined, telegramApi: env.TELEGRAM_API || "https://api.telegram.org",
    whatsappToken: env.WHATSAPP_TOKEN || undefined, whatsappPhoneId: env.WHATSAPP_PHONE_ID || undefined, whatsappOn: env.WHATSAPP_ON === "1", whatsappApi: env.WHATSAPP_API || "https://graph.facebook.com/v23.0",
    shopUrl: env.SHOP_URL || undefined,
  };
}

/** The update text for each stage of an order (short, plain, with the order id). */
export function messageFor(kind: string, o: { order_id: string; total?: number; name?: string }, extra: Record<string, string | number | undefined> = {}): string {
  const id = o.order_id;
  switch (kind) {
    case "placed": return `Oat & Ember: order ${id} received (₹${o.total}). Pay with the UPI QR on your order page${extra.link ? `: ${extra.link}` : ""}.`;
    case "paid": return `Oat & Ember: payment for ${id} received${extra.utr ? ` (UTR ${extra.utr})` : ""}. We are packing your cookies.`;
    case "claim": return `Oat & Ember: we got your payment screenshot for ${id}. Our finance team is checking it.`;
    case "claim_rejected": return `Oat & Ember: we could not confirm the payment for ${id}${extra.why ? ` (${extra.why})` : ""}. Please check your order page.`;
    case "out_for_delivery": return `Oat & Ember: ${id} is out for delivery${extra.van ? ` (van ${extra.van})` : ""}. Your delivery code is ${extra.code}. Give it to the driver only when you have the cookies.`;
    case "delivered": return `Oat & Ember: ${id} was delivered. Enjoy! Reply on the order page if anything is wrong.`;
    case "delivery_failed": return `Oat & Ember: we could not deliver ${id}${extra.why ? ` (${extra.why})` : ""}. We will try again.`;
    case "refund_requested": return `Oat & Ember: refund request ${extra.ref} for ${id} is recorded. A person will review it.`;
    case "refund_approved": return `Oat & Ember: refund ${extra.ref} for ${id} is approved. The money will be sent to your account.`;
    case "refund_rejected": return `Oat & Ember: refund ${extra.ref} for ${id} was not approved: ${extra.why}.`;
    case "refund_sent": return `Oat & Ember: refund ${extra.ref} for ${id} was sent (UTR ${extra.utr}).`;
    case "ticket_reply": return `Oat & Ember support about ${id}: ${extra.text}`;
    default: return `Oat & Ember: update on ${id}: ${kind}`;
  }
}

export class Notifier {
  cfg: NotifyCfg; outbox: Msg[] = []; contacts = new Map<string, Contact>(); fetchImpl: typeof fetch;
  /** start codes waiting for a Telegram /start: code -> order id */
  tgCodes = new Map<string, string>(); tgOffset = 0;
  constructor(cfg: NotifyCfg, fetchImpl: typeof fetch = fetch) { this.cfg = cfg; this.fetchImpl = fetchImpl; }

  channels(): Record<Channel, { on: boolean; free: boolean; why: string }> {
    return {
      inapp: { on: true, free: true, why: "order page and installed app" },
      telegram: { on: !!this.cfg.telegramToken, free: true, why: this.cfg.telegramToken ? `bot @${this.cfg.telegramBot ?? "?"}` : "needs a bot token from @BotFather (free)" },
      email: { on: true, free: true, why: "queued for the company mailbox (SMTP worker)" },
      whatsapp: { on: !!(this.cfg.whatsappOn && this.cfg.whatsappToken && this.cfg.whatsappPhoneId), free: false, why: "Meta charges per delivered message (~₹0.12–0.15 utility, India)" },
    };
  }
  setContact(c: Contact): void { this.contacts.set(c.order_id, { ...(this.contacts.get(c.order_id) ?? {}), ...c }); }
  /** A one-time code for the Telegram deep link of an order. */
  telegramLink(orderId: string, code: string): string | null {
    if (!this.cfg.telegramBot) return null;
    this.tgCodes.set(code, orderId);
    return `https://t.me/${this.cfg.telegramBot}?start=${code}`;
  }
  /** Read the bot's new messages; a "/start <code>" links that chat to the order. Returns the orders linked now. */
  async pollTelegram(): Promise<string[]> {
    if (!this.cfg.telegramToken) return [];
    const r = await this.fetchImpl(`${this.cfg.telegramApi}/bot${this.cfg.telegramToken}/getUpdates?timeout=0&offset=${this.tgOffset}`, { signal: AbortSignal.timeout(10000) });
    const j: any = await r.json(); const linked: string[] = [];
    for (const u of j.result ?? []) {
      this.tgOffset = Math.max(this.tgOffset, u.update_id + 1);
      const text: string = u.message?.text ?? ""; const chat = u.message?.chat?.id;
      const m = text.match(/^\/start\s+([A-Za-z0-9_-]{6,64})$/);
      if (m && chat !== undefined && this.tgCodes.has(m[1])) {
        const oid = this.tgCodes.get(m[1])!; this.setContact({ order_id: oid, telegramChat: String(chat) }); linked.push(oid);
        await this.sendTelegram(String(chat), `Oat & Ember: you will get updates for ${oid} here.`, oid);
      }
    }
    return linked;
  }
  private async sendTelegram(chat: string, text: string, orderId: string): Promise<Msg> {
    const m: Msg = { at: new Date().toISOString(), order_id: orderId, channel: "telegram", to: chat, text, status: "sent" };
    try {
      const r = await this.fetchImpl(`${this.cfg.telegramApi}/bot${this.cfg.telegramToken}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: chat, text }), signal: AbortSignal.timeout(10000) });
      const j: any = await r.json(); if (!j.ok) { m.status = "failed"; m.error = j.description ?? `HTTP ${r.status}`; }
    } catch (e) { m.status = "failed"; m.error = (e as Error).message; }
    this.outbox.push(m); return m;
  }
  /** Send an update for an order on every channel it has (in-app always; the paid WhatsApp only when the owner turned it on). */
  async send(orderId: string, text: string): Promise<Msg[]> {
    const c = this.contacts.get(orderId) ?? { order_id: orderId }; const at = new Date().toISOString(); const out: Msg[] = [];
    const inapp: Msg = { at, order_id: orderId, channel: "inapp", to: "order page", text, status: "sent" }; this.outbox.push(inapp); out.push(inapp);
    if (c.telegramChat && this.cfg.telegramToken) out.push(await this.sendTelegram(c.telegramChat, text, orderId));
    if (c.email) { const m: Msg = { at, order_id: orderId, channel: "email", to: c.email, text, status: "queued" }; this.outbox.push(m); out.push(m); }
    if (c.whatsapp && c.phone && this.channels().whatsapp.on) {
      const m: Msg = { at, order_id: orderId, channel: "whatsapp", to: c.phone, text, status: "sent" };
      try {
        const r = await this.fetchImpl(`${this.cfg.whatsappApi}/${this.cfg.whatsappPhoneId}/messages`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${this.cfg.whatsappToken}` },
          body: JSON.stringify({ messaging_product: "whatsapp", to: `91${c.phone}`, type: "text", text: { body: text } }), signal: AbortSignal.timeout(10000) });
        if (!r.ok) { m.status = "failed"; m.error = `HTTP ${r.status}`; }
      } catch (e) { m.status = "failed"; m.error = (e as Error).message; }
      this.outbox.push(m); out.push(m);
    }
    return out;
  }
  forOrder(orderId: string): Msg[] { return this.outbox.filter((m) => m.order_id === orderId); }
}
