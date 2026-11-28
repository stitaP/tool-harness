// US0442: Customer feedback capture — tests.
// Run: node --test tests/E5-S2-customer-feedback.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  submitFeedback,
  listFeedback,
  getFeedbackForOrder,
  handleFeedback,
  FeedbackError,
  FEEDBACK_FILE,
  FEEDBACK_SUBMITTED_EVENT,
  MAX_COMMENT_LENGTH,
} from "../src/modules/feedback.ts";
import { OrderBook } from "../src/modules/orders.ts";

async function makeDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), "dineflow-feedback-"));
}

function makeBook(dir) {
  return new OrderBook({ tables: [{ id: "T1", seats: 4 }], dir });
}

function placeOrder(book) {
  // Place a dine-in order on table T1 so an order id exists.
  const { order } = book.placeOrder({
    tableId: "T1",
    items: [{ itemId: "DOSA", name: "Masala Dosa", quantity: 1, unitPrice: 120 }],
  });
  return order.id;
}

test("given an order exists, submitting feedback saves it against that order", async () => {
  const dir = await makeDir();
  const book = makeBook(dir);
  const orderId = placeOrder(book);

  const record = await submitFeedback(
    { orderId, rating: 5, comment: "Great food!" },
    { dir, book, now: () => new Date("2026-11-27T12:00:00.000Z") },
  );

  assert.equal(record.orderId, orderId);
  assert.equal(record.rating, 5);
  assert.equal(record.comment, "Great food!");
  assert.equal(record.at, "2026-11-27T12:00:00.000Z");
  assert.ok(record.id, "feedback record has an id");

  // Persisted to data/feedback.jsonl as one JSON line.
  const filePath = path.join(dir, FEEDBACK_FILE);
  const text = await fs.readFile(filePath, "utf8");
  const lines = text.trim().split("\n");
  assert.equal(lines.length, 1);
  const stored = JSON.parse(lines[0]);
  assert.deepEqual(stored, record);

  // Readable back through the module.
  assert.deepEqual(await listFeedback(dir), [record]);
  assert.deepEqual(await getFeedbackForOrder(orderId, dir), record);
});

test("feedback is associated with the correct order context (unknown order -> 400)", async () => {
  const dir = await makeDir();
  const book = makeBook(dir);
  placeOrder(book);

  await assert.rejects(
    () => submitFeedback({ orderId: "ORD-DOES-NOT-EXIST", rating: 4 }, { dir, book }),
    (err) => err instanceof FeedbackError && err.status === 400,
  );
  // Nothing persisted for the unknown order.
  assert.deepEqual(await listFeedback(dir), []);
});

test("missing order reference is rejected without inventing a customer identity", async () => {
  const dir = await makeDir();
  const book = makeBook(dir);
  await assert.rejects(
    () => submitFeedback({ orderId: "", rating: 3 }, { dir, book }),
    (err) => err instanceof FeedbackError && err.status === 400,
  );
  await assert.rejects(
    () => submitFeedback({ rating: 3 } , { dir, book }),
    (err) => err instanceof FeedbackError && err.status === 400,
  );
});

test("one feedback per order: a second submission for the same order -> 400", async () => {
  const dir = await makeDir();
  const book = makeBook(dir);
  const orderId = placeOrder(book);
  await submitFeedback({ orderId, rating: 4 }, { dir, book });
  await assert.rejects(
    () => submitFeedback({ orderId, rating: 5, comment: "again" }, { dir, book }),
    (err) => err instanceof FeedbackError && err.status === 400,
  );
  // Still exactly one record.
  assert.equal((await listFeedback(dir)).length, 1);
});

test("rating must be an integer 1-5 and comment at most 500 chars", async () => {
  const dir = await makeDir();
  const book = makeBook(dir);
  const orderId = placeOrder(book);
  for (const rating of [0, 6, 2.5, NaN]) {
    await assert.rejects(
      () => submitFeedback({ orderId, rating }, { dir, book }),
      (err) => err instanceof FeedbackError && err.status === 400,
    );
  }
  await assert.rejects(
    () => submitFeedback({ orderId, rating: 3, comment: "x".repeat(MAX_COMMENT_LENGTH + 1) }, { dir, book }),
    (err) => err instanceof FeedbackError && err.status === 400,
  );
  // A comment of exactly 500 chars is fine.
  const ok = await submitFeedback(
    { orderId, rating: 3, comment: "x".repeat(MAX_COMMENT_LENGTH) },
    { dir, book },
  );
  assert.equal(ok.comment.length, MAX_COMMENT_LENGTH);
});

test("a submitted feedback publishes a live feedback.submitted event with id and ISO at", async () => {
  const dir = await makeDir();
  const book = makeBook(dir);
  const orderId = placeOrder(book);
  const events = [];
  const sse = { publishJson: (event, payload) => events.push({ event, payload }) };
  const record = await submitFeedback(
    { orderId, rating: 4 },
    { dir, book, sse, now: () => new Date("2026-11-27T13:00:00.000Z") },
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].event, FEEDBACK_SUBMITTED_EVENT);
  assert.equal(events[0].payload.id, record.id);
  assert.equal(events[0].payload.orderId, orderId);
  assert.equal(events[0].payload.at, "2026-11-27T13:00:00.000Z");
});

// -- HTTP handler -----------------------------------------------------------

function mockRes() {
  return {
    statusCode: 0,
    body: "",
    headers: {},
    writeHead(status, headers) {
      this.statusCode = status;
      this.headers = headers;
    },
    end(payload) {
      this.body = payload;
    },
    json() {
      return JSON.parse(this.body);
    },
  };
}

function mockReq(method, url, body) {
  async function* chunks() {
    if (body !== undefined) yield Buffer.from(JSON.stringify(body));
  }
  return { method, url, [Symbol.asyncIterator]: chunks };
}

test("POST /api/feedback returns 201 and persists; GET returns the record", async () => {
  const dir = await makeDir();
  const book = makeBook(dir);
  const orderId = placeOrder(book);

  const postRes = mockRes();
  await handleFeedback(
    mockReq("POST", "/api/feedback", { orderId, rating: 5, comment: "Loved it" }),
    postRes,
    { dir, book },
  );
  assert.equal(postRes.statusCode, 201);
  assert.equal(postRes.json().feedback.orderId, orderId);

  const getRes = mockRes();
  await handleFeedback(mockReq("GET", `/api/feedback?orderId=${orderId}`, undefined), getRes, { dir });
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.json().feedback.rating, 5);

  const missing = mockRes();
  await handleFeedback(mockReq("GET", "/api/feedback?orderId=NOPE", undefined), missing, { dir });
  assert.equal(missing.statusCode, 404);
});

test("POST /api/feedback with unknown order returns 400", async () => {
  const dir = await makeDir();
  const book = makeBook(dir);
  const res = mockRes();
  await handleFeedback(
    mockReq("POST", "/api/feedback", { orderId: "ORD-UNKNOWN", rating: 2 }),
    res,
    { dir, book },
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().status, "error");
});
