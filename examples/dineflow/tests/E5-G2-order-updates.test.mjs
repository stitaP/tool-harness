// US0446: free order update notifier — Telegram / WhatsApp / email order
// status updates on the shared order events stream.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  OrderUpdateNotifier,
  channelConfigFromEnv,
  createOrderEventStream,
  hasAnyChannel,
  messageFor,
  whatsappClickToChatLink,
  ORDER_EVENTS,
  SENT_EVENT,
  SKIPPED_EVENT,
  FAILED_EVENT,
  UPDATES_LOG_FILE,
} from '../src/modules/orderUpdates.ts';

function makeDir() {
  return mkdtempSync(join(tmpdir(), 'order-updates-'));
}

const FULL_ENV = {
  TELEGRAM_BOT_TOKEN: 'tg-token',
  TELEGRAM_CHAT_ID: 'chat-1',
  WHATSAPP_NUMBER: '+91 98765 43210',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_USER: 'user',
  SMTP_PASS: 'pass',
  EMAIL_FROM: 'orders@dineflow.test',
};

function makeNotifier(dir, env = FULL_ENV, extra = {}) {
  const published = [];
  const sent = [];
  const notifier = new OrderUpdateNotifier({
    env,
    dir,
    publish: (event, payload) => published.push({ event, payload }),
    senders: {
      telegram: async (_c, text, contact) => {
        sent.push({ channel: 'telegram', text, to: contact.telegramChatId });
        return `telegram:${contact.telegramChatId}`;
      },
      whatsapp: (_c, text, contact) => {
        sent.push({ channel: 'whatsapp', text, to: contact.whatsappNumber });
        return whatsappClickToChatLink(contact.whatsappNumber, text);
      },
      email: async (_c, text, contact) => {
        sent.push({ channel: 'email', text, to: contact.email });
        return `mailto:${contact.email}`;
      },
    },
    ...extra,
  });
  return { notifier, published, sent };
}

test('channel config comes from environment variables; unconfigured channels are null', () => {
  const cfg = channelConfigFromEnv(FULL_ENV);
  assert.equal(cfg.telegram.botToken, 'tg-token');
  assert.equal(cfg.telegram.chatId, 'chat-1');
  assert.equal(cfg.whatsapp.number, '+91 98765 43210');
  assert.equal(cfg.email.host, 'smtp.example.com');
  assert.equal(cfg.email.port, 587);
  assert.equal(cfg.email.from, 'orders@dineflow.test');
  assert.ok(hasAnyChannel(cfg));

  const empty = channelConfigFromEnv({});
  assert.equal(empty.telegram, null);
  assert.equal(empty.whatsapp, null);
  assert.equal(empty.email, null);
  assert.equal(hasAnyChannel(empty), false);
});

test('notifier listens to the shared order status events', () => {
  assert.deepEqual([...ORDER_EVENTS], [
    'order.created',
    'order.kot',
    'order.served',
    'order.paid',
    'delivery.position',
  ]);
});

test('message templates map each order status event', () => {
  assert.match(messageFor('order.created', { orderId: 'ORD1' }), /ORD1/);
  assert.match(messageFor('order.kot', { orderId: 'ORD1' }), /kitchen/i);
  assert.match(messageFor('order.served', { orderId: 'ORD1' }), /served/i);
  assert.match(messageFor('order.paid', { orderId: 'ORD1' }), /payment/i);
  assert.match(messageFor('delivery.position', { orderId: 'ORD1' }), /delivery/i);
});

test('Telegram update is sent when the order moves to confirmed', async () => {
  const dir = makeDir();
  try {
    const { notifier, sent, published } = makeNotifier(dir);
    const results = await notifier.handleEvent('order.created', {
      orderId: 'ORD-100',
      telegramChatId: 'chat-9',
    });
    const tg = results.find((r) => r.channel === 'telegram');
    assert.equal(tg.state, 'sent');
    assert.equal(sent.filter((s) => s.channel === 'telegram').length, 1);
    assert.match(sent[0].text, /ORD-100/);
    assert.ok(published.some((p) => p.event === SENT_EVENT && p.payload.orderId === 'ORD-100'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('WhatsApp update is sent when the order moves to preparing', async () => {
  const dir = makeDir();
  try {
    const { notifier, sent } = makeNotifier(dir);
    const results = await notifier.handleEvent('order.kot', {
      orderId: 'ORD-200',
      whatsappNumber: '+91 90000 00001',
    });
    const wa = results.find((r) => r.channel === 'whatsapp');
    assert.equal(wa.state, 'sent');
    assert.match(wa.detail, /^https:\/\/wa\.me\/919000000001\?text=/);
    assert.ok(sent.some((s) => s.channel === 'whatsapp' && /ORD-200/.test(s.text)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('email update is sent when the order moves to ready or delivered', async () => {
  const dir = makeDir();
  try {
    const { notifier, sent } = makeNotifier(dir);
    const ready = await notifier.handleEvent('order.served', {
      orderId: 'ORD-300',
      email: 'guest@example.com',
    });
    assert.equal(ready.find((r) => r.channel === 'email').state, 'sent');
    const delivered = await notifier.handleEvent('delivery.position', {
      orderId: 'ORD-301',
      email: 'guest@example.com',
    });
    assert.equal(delivered.find((r) => r.channel === 'email').state, 'sent');
    assert.equal(sent.filter((s) => s.channel === 'email').length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unconfigured channel is skipped and the order flow continues', async () => {
  const dir = makeDir();
  try {
    // Only Telegram configured: WhatsApp and email must be skipped, not fail.
    const { notifier, published } = makeNotifier(dir, {
      TELEGRAM_BOT_TOKEN: 'tg-token',
      TELEGRAM_CHAT_ID: 'chat-1',
    });
    const results = await notifier.handleEvent('order.created', {
      orderId: 'ORD-400',
      telegramChatId: 'chat-1',
    });
    assert.equal(results.find((r) => r.channel === 'telegram').state, 'sent');
    assert.equal(results.find((r) => r.channel === 'whatsapp').state, 'skipped');
    assert.equal(results.find((r) => r.channel === 'email').state, 'skipped');
    assert.ok(
      published.some((p) => p.event === SKIPPED_EVENT && p.payload.channel === 'whatsapp'),
    );
    // No channel configured at all: everything skipped, nothing thrown.
    const none = makeNotifier(dir, {});
    const results2 = await none.notifier.handleEvent('order.paid', { orderId: 'ORD-401' });
    assert.ok(results2.every((r) => r.state === 'skipped'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('failed dispatch is logged as failed and does not break other channels', async () => {
  const dir = makeDir();
  try {
    const { notifier, published } = makeNotifier(dir, FULL_ENV, {
      senders: {
        telegram: async () => {
          throw new Error('telegram api down');
        },
        whatsapp: (_c, text, contact) => whatsappClickToChatLink(contact.whatsappNumber, text),
        email: async (_c, _t, contact) => `mailto:${contact.email}`,
      },
    });
    const results = await notifier.handleEvent('order.created', {
      orderId: 'ORD-500',
      telegramChatId: 'chat-1',
      whatsappNumber: '+91 90000 00002',
      email: 'guest@example.com',
    });
    assert.equal(results.find((r) => r.channel === 'telegram').state, 'failed');
    assert.equal(results.find((r) => r.channel === 'whatsapp').state, 'sent');
    assert.equal(results.find((r) => r.channel === 'email').state, 'sent');
    assert.ok(published.some((p) => p.event === FAILED_EVENT && p.payload.channel === 'telegram'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('one message per status per order; delivery attempts are logged and summarized', async () => {
  const dir = makeDir();
  try {
    const { notifier } = makeNotifier(dir);
    await notifier.handleEvent('order.created', { orderId: 'ORD-600', telegramChatId: 'c' });
    const again = await notifier.handleEvent('order.created', {
      orderId: 'ORD-600',
      telegramChatId: 'c',
    });
    assert.equal(again.find((r) => r.channel === 'telegram').state, 'skipped');

    // Wait for the async log writes, then read the console-facing status.
    await new Promise((r) => setTimeout(r, 50));
    const records = notifier.status(dir);
    assert.ok(records.length >= 3);
    assert.ok(records.every((r) => r.orderId && r.channel && r.state && r.at));
    const summary = notifier.summary(dir);
    assert.equal(summary.sent + summary.skipped + summary.failed, records.length);
    assert.ok(summary.sent >= 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('subscribe wires the notifier to the event stream and can be undone', async () => {
  const dir = makeDir();
  try {
    const { notifier, sent } = makeNotifier(dir);
    const stream = createOrderEventStream();
    const unsubscribe = notifier.subscribe(stream);
    stream.emit('order.kot', { orderId: 'ORD-700', whatsappNumber: '+91 90000 00003' });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(sent.some((s) => s.channel === 'whatsapp' && /ORD-700/.test(s.text)));
    unsubscribe();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
