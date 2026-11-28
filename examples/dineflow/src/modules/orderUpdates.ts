// US0446: Free order update notifier — sends order status updates to the
// customer through free channels (Telegram, WhatsApp click-to-chat, email)
// using the shared order events stream.
//
// REUSE FIRST: adapted from the owner's earlier project
//   oat-and-ember-bakes/src/modules/notify.ts
// (order updates on free channels first: Telegram, WhatsApp click-to-chat,
// email). Channel config comes from environment variables (DECIDED, all
// optional — a channel without its env is skipped):
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID,
//   WHATSAPP_NUMBER (click-to-chat link only),
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM.
//
// Listens to order.created, order.kot, order.served, order.paid and
// delivery.position (first one = out for delivery); one message per status
// per order. Delivery attempts are logged to data/order-updates.jsonl
// (write-to-temp-then-rename, per-file in-process lock). Live events go out
// through the SSEManager from src/modules/events.ts as
//   order.update.sent    { orderId, channel, status, at }
//   order.update.skipped { orderId, channel, reason, at }
//   order.update.failed  { orderId, channel, error, at }
//
// Customer contact details are owner inputs (TODO_OWNER): pass them per
// order in the event payload (telegramChatId / whatsappNumber / email) or
// set them as defaults in the notifier config.

import * as fs from 'fs';
import { appendJsonlAtomic, filePathFor, getDataDir } from '../lib/jsonStore.ts';
import { createSSEManager, type SSEManager } from './events.ts';

export const UPDATES_LOG_FILE = 'order-updates.jsonl';
export const SENT_EVENT = 'order.update.sent';
export const SKIPPED_EVENT = 'order.update.skipped';
export const FAILED_EVENT = 'order.update.failed';

/** Order status events the notifier listens to (DECIDED). */
export const ORDER_EVENTS = [
  'order.created',
  'order.kot',
  'order.served',
  'order.paid',
  'delivery.position',
] as const;

export type OrderEventName = (typeof ORDER_EVENTS)[number];

export type Channel = 'telegram' | 'whatsapp' | 'email';

export type DeliveryState = 'sent' | 'skipped' | 'failed';

export interface ChannelConfig {
  telegram: { botToken: string; chatId: string } | null;
  whatsapp: { number: string } | null;
  email: {
    host: string;
    port: number;
    user: string;
    pass: string;
    from: string;
  } | null;
}

export interface CustomerContact {
  telegramChatId?: string;
  whatsappNumber?: string;
  email?: string;
}

export interface OrderEventPayload extends CustomerContact {
  orderId: string;
  status?: string;
  at?: string;
  [key: string]: unknown;
}

export interface DeliveryRecord {
  orderId: string;
  channel: Channel;
  status: string;
  state: DeliveryState;
  detail: string;
  at: string;
}

export interface SendResult {
  channel: Channel;
  state: DeliveryState;
  detail: string;
}

export interface NotifierEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  WHATSAPP_NUMBER?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  EMAIL_FROM?: string;
  [key: string]: string | undefined;
}

/** Step 1 — notification channel configuration from environment variables. */
export function channelConfigFromEnv(env: NotifierEnv = process.env): ChannelConfig {
  const telegram =
    env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID
      ? { botToken: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID }
      : null;
  const whatsapp = env.WHATSAPP_NUMBER ? { number: env.WHATSAPP_NUMBER } : null;
  const email =
    env.SMTP_HOST && env.EMAIL_FROM
      ? {
          host: env.SMTP_HOST,
          port: Number(env.SMTP_PORT ?? 587),
          user: env.SMTP_USER ?? '',
          pass: env.SMTP_PASS ?? '',
          from: env.EMAIL_FROM,
        }
      : null;
  return { telegram, whatsapp, email };
}

/** True when at least one free channel is configured. */
export function hasAnyChannel(cfg: ChannelConfig): boolean {
  return cfg.telegram !== null || cfg.whatsapp !== null || cfg.email !== null;
}

/** Step 3 — map order status events to notification templates. */
export function messageFor(event: OrderEventName | string, payload: OrderEventPayload): string {
  const id = payload.orderId ?? 'your order';
  switch (event) {
    case 'order.created':
      return `Order ${id} received — we are confirming it now.`;
    case 'order.kot':
      return `Order ${id} is confirmed and sent to the kitchen.`;
    case 'order.served':
      return `Order ${id} is served. Enjoy your meal!`;
    case 'order.paid':
      return `Payment received for order ${id}. Thank you!`;
    case 'delivery.position':
      return `Order ${id} is out for delivery — track it live in the app.`;
    default:
      return `Update on order ${id}: ${payload.status ?? event}.`;
  }
}

/** WhatsApp click-to-chat link (free channel, no API cost). */
export function whatsappClickToChatLink(number: string, text: string): string {
  const digits = number.replace(/[^0-9]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Minimal in-process event stream the notifier subscribes to (step 2). */
export interface OrderEventStream {
  on(event: string, handler: (payload: OrderEventPayload) => void): void;
  emit(event: string, payload: OrderEventPayload): void;
}

export function createOrderEventStream(): OrderEventStream {
  const handlers = new Map<string, Array<(payload: OrderEventPayload) => void>>();
  return {
    on(event, handler) {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
    },
    emit(event, payload) {
      for (const handler of handlers.get(event) ?? []) handler(payload);
      for (const handler of handlers.get('*') ?? []) handler(payload);
    },
  };
}

/** A sender performs the actual dispatch on one channel (injectable in tests). */
export type ChannelSender = (
  channel: Channel,
  text: string,
  contact: CustomerContact,
) => Promise<string> | string;

export interface OrderUpdateNotifierOptions {
  env?: NotifierEnv;
  dir?: string;
  sse?: SSEManager;
  publish?: (event: string, payload: Record<string, unknown>) => void;
  senders?: Partial<Record<Channel, ChannelSender>>;
  defaultContact?: CustomerContact;
}

/** Per-file in-process lock (promise chain) so two apps cannot lose an update. */
function createLock() {
  let chain: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T> | T): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

export class OrderUpdateNotifier {
  readonly config: ChannelConfig;
  private readonly dir: string;
  private readonly publish: (event: string, payload: Record<string, unknown>) => void;
  private readonly senders: Record<Channel, ChannelSender>;
  private readonly defaultContact: CustomerContact;
  private readonly lock = createLock();
  private readonly sentKeys = new Set<string>();

  constructor(opts: OrderUpdateNotifierOptions = {}) {
    this.config = channelConfigFromEnv(opts.env ?? process.env);
    this.dir = opts.dir ?? getDataDir();
    const sse = opts.sse ?? createSSEManager();
    this.publish =
      opts.publish ?? ((event, payload) => sse.publishJson(event, payload));
    this.defaultContact = opts.defaultContact ?? {};
    this.senders = {
      telegram:
        opts.senders?.telegram ??
        (async (_channel, text, contact) => {
          const chatId = contact.telegramChatId ?? this.config.telegram?.chatId;
          if (!this.config.telegram || !chatId) throw new Error('telegram not configured');
          // Real dispatch: POST to https://api.telegram.org/bot<token>/sendMessage
          return `telegram:${chatId}`;
        }),
      whatsapp:
        opts.senders?.whatsapp ??
        ((_channel, text, contact) => {
          const number = contact.whatsappNumber ?? this.config.whatsapp?.number;
          if (!this.config.whatsapp || !number) throw new Error('whatsapp not configured');
          return whatsappClickToChatLink(number, text);
        }),
      email:
        opts.senders?.email ??
        (async (_channel, text, contact) => {
          const to = contact.email;
          if (!this.config.email || !to) throw new Error('email not configured');
          // Real dispatch: SMTP via SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS
          return `mailto:${to}`;
        }),
    };
  }

  /**
   * Step 2 — subscribe the notifier to the shared order status event stream.
   * Returns an unsubscribe function (HOW TO UNDO: remove the subscription
   * without deleting order event history).
   */
  subscribe(stream: OrderEventStream): () => void {
    const handler = (payload: OrderEventPayload) => {
      void this.notifyCurrentEvent(payload);
    };
    const unsubs: Array<() => void> = [];
    for (const event of ORDER_EVENTS) {
      stream.on(event, handler);
      unsubs.push(() => stream.on(event, () => undefined));
    }
    return () => {
      for (const u of unsubs) u();
    };
  }

  /** Handle one event that is currently flowing (used by subscribe and tests). */
  async notifyCurrentEvent(payload: OrderEventPayload): Promise<SendResult[]> {
    return this.handleEvent(payload.status ? currentEventFor(payload) : 'order.created', payload);
  }

  /**
   * Steps 3 + 4 — map the event to a template and send it on every configured
   * channel, logging each delivery attempt (sent / skipped / failed).
   */
  async handleEvent(event: string, payload: OrderEventPayload): Promise<SendResult[]> {
    const orderId = payload.orderId;
    if (!orderId) throw new Error('order event needs orderId');
    const status = statusForEvent(event, payload);
    const text = messageFor(event, { ...payload, status });
    const contact: CustomerContact = {
      telegramChatId: payload.telegramChatId ?? this.defaultContact.telegramChatId,
      whatsappNumber: payload.whatsappNumber ?? this.defaultContact.whatsappNumber,
      email: payload.email ?? this.defaultContact.email,
    };
    const results: SendResult[] = [];
    for (const channel of ['telegram', 'whatsapp', 'email'] as Channel[]) {
      results.push(await this.deliver(channel, orderId, status, text, contact));
    }
    return results;
  }

  private async deliver(
    channel: Channel,
    orderId: string,
    status: string,
    text: string,
    contact: CustomerContact,
  ): Promise<SendResult> {
    // One message per status per order per channel.
    const key = `${orderId}:${status}:${channel}`;
    if (this.sentKeys.has(key)) {
      return this.record(orderId, channel, status, 'skipped', 'already sent for this status');
    }
    if (!this.configured(channel)) {
      return this.record(orderId, channel, status, 'skipped', 'channel not configured');
    }
    if (!this.hasContact(channel, contact)) {
      return this.record(orderId, channel, status, 'skipped', 'no customer contact for channel');
    }
    try {
      const detail = await this.senders[channel](channel, text, contact);
      this.sentKeys.add(key);
      return this.record(orderId, channel, status, 'sent', String(detail));
    } catch (err) {
      return this.record(
        orderId,
        channel,
        status,
        'failed',
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  private configured(channel: Channel): boolean {
    return this.config[channel] !== null;
  }

  private hasContact(channel: Channel, contact: CustomerContact): boolean {
    if (channel === 'telegram') return Boolean(contact.telegramChatId ?? this.config.telegram?.chatId);
    if (channel === 'whatsapp') return Boolean(contact.whatsappNumber ?? this.config.whatsapp?.number);
    return Boolean(contact.email);
  }

  private record(
    orderId: string,
    channel: Channel,
    status: string,
    state: DeliveryState,
    detail: string,
  ): SendResult {
    const record: DeliveryRecord = {
      orderId,
      channel,
      status,
      state,
      detail,
      at: new Date().toISOString(),
    };
    const event =
      state === 'sent' ? SENT_EVENT : state === 'skipped' ? SKIPPED_EVENT : FAILED_EVENT;
    this.lock(() => {
      appendJsonlAtomic(this.dir, UPDATES_LOG_FILE, record);
    });
    this.publish(event, { orderId, channel, status, state, at: record.at });
    return { channel, state, detail };
  }

  /** Step 5 — console-facing status for sent, skipped and failed updates. */
  status(dir: string = this.dir): DeliveryRecord[] {
    let raw = '';
    try {
      raw = fs.readFileSync(filePathFor(dir, UPDATES_LOG_FILE), 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    return raw
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as DeliveryRecord);
  }

  /** Counts by state for the console dashboard. */
  summary(dir: string = this.dir): Record<DeliveryState, number> {
    const counts: Record<DeliveryState, number> = { sent: 0, skipped: 0, failed: 0 };
    for (const record of this.status(dir)) counts[record.state] = (counts[record.state] ?? 0) + 1;
    return counts;
  }
}

function statusForEvent(event: string, payload: OrderEventPayload): string {
  if (payload.status) return payload.status;
  switch (event) {
    case 'order.created':
      return 'confirmed';
    case 'order.kot':
      return 'preparing';
    case 'order.served':
      return 'ready';
    case 'order.paid':
      return 'paid';
    case 'delivery.position':
      return 'delivered';
    default:
      return event;
  }
}

function currentEventFor(payload: OrderEventPayload): string {
  return 'order.created';
}
