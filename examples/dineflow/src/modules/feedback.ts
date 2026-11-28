// NO REUSE: the named source supportTickets.ts is an in-memory ticket desk (Map + status state machine) with no JSONL persistence, so it does not fit order-tied feedback storage; its validation/lock patterns were adapted by hand instead.
// US0442: Customer feedback capture — module.
// Feedback is tied to an order: one feedback per order, a 1-5 rating plus an
// optional comment (max 500 chars). Records are appended to data/feedback.jsonl
// (write-to-temp-then-rename, guarded by a per-file in-process lock).
// Adapted from the owner's earlier project pattern
// (oat-and-ember-bakes/src/modules/supportTickets.ts).
import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const FEEDBACK_FILE = "feedback.jsonl";
export const FEEDBACK_SUBMITTED_EVENT = "feedback.submitted";
export const MAX_COMMENT_LENGTH = 500;
export const MIN_RATING = 1;
export const MAX_RATING = 5;

export interface FeedbackRecord {
  id: string;
  orderId: string;
  rating: number;
  comment?: string;
  at: string;
}

export interface FeedbackInput {
  orderId?: string;
  rating?: number;
  comment?: string;
}

export class FeedbackError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "FeedbackError";
    this.status = status;
  }
}

interface FeedbackDeps {
  dir: string;
  book?: unknown;
  sse?: { publishJson: (event: string, payload: unknown) => void };
  now?: () => Date;
}

// Per-file in-process lock (promise chain) so two callers cannot lose an update.
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(key, next.catch(() => {}));
  return next;
}

function feedbackPath(dir: string): string {
  return path.join(dir, FEEDBACK_FILE);
}

async function readAll(dir: string): Promise<FeedbackRecord[]> {
  try {
    const text = await fs.readFile(feedbackPath(dir), "utf8");
    return text
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .map((l) => JSON.parse(l) as FeedbackRecord);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

async function append(dir: string, record: FeedbackRecord): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const tmp = feedbackPath(dir) + ".tmp-" + process.pid + "-" + crypto.randomBytes(4).toString("hex");
  const existing = await readAll(dir);
  const lines = [...existing, record].map((r) => JSON.stringify(r)).join("\n") + "\n";
  await fs.writeFile(tmp, lines, "utf8");
  await fs.rename(tmp, feedbackPath(dir));
}

// Order-reference matching rule: the orderId must match an existing order in
// the shared order book. No new customer identity model is invented.
function orderExists(book: unknown, orderId: string): boolean {
  if (!book) return false;
  const b = book as Record<string, unknown>;
  const candidates: Array<() => unknown> = [
    () => (typeof b.getOrder === "function" ? b.getOrder(orderId) : undefined),
    () => (typeof b.findOrder === "function" ? b.findOrder(orderId) : undefined),
    () => (typeof b.order === "function" ? b.order(orderId) : undefined),
    () => {
      const orders = b.orders;
      if (orders instanceof Map) return orders.get(orderId);
      if (orders && typeof orders === "object") return (orders as Record<string, unknown>)[orderId];
      return undefined;
    },
    () => {
      const list = b.listOrders;
      if (typeof list === "function") {
        const all = (list as () => Array<{ id?: string }>)();
        return all.find((o) => o && o.id === orderId);
      }
      return undefined;
    },
  ];
  for (const c of candidates) {
    try {
      const found = c();
      if (found) return true;
    } catch {
      /* try next shape */
    }
  }
  return false;
}

export async function submitFeedback(
  input: FeedbackInput,
  deps: FeedbackDeps,
): Promise<FeedbackRecord> {
  const { dir, book, sse, now } = deps;
  const orderId = typeof input.orderId === "string" ? input.orderId.trim() : "";
  if (!orderId) {
    throw new FeedbackError("orderId is required: feedback is tied to an order", 400);
  }
  if (!Number.isInteger(input.rating) || (input.rating as number) < MIN_RATING || (input.rating as number) > MAX_RATING) {
    throw new FeedbackError(`rating must be an integer between ${MIN_RATING} and ${MAX_RATING}`, 400);
  }
  if (input.comment !== undefined && input.comment !== null) {
    if (typeof input.comment !== "string") {
      throw new FeedbackError("comment must be a string", 400);
    }
    if (input.comment.length > MAX_COMMENT_LENGTH) {
      throw new FeedbackError(`comment must be at most ${MAX_COMMENT_LENGTH} characters`, 400);
    }
  }
  if (!orderExists(book, orderId)) {
    throw new FeedbackError(`unknown orderId: ${orderId}`, 400);
  }

  return withLock(feedbackPath(dir), async () => {
    const existing = await readAll(dir);
    if (existing.some((r) => r.orderId === orderId)) {
      throw new FeedbackError(`feedback already submitted for order ${orderId}`, 400);
    }
    const record: FeedbackRecord = {
      id: "FB-" + crypto.randomBytes(6).toString("hex").toUpperCase(),
      orderId,
      rating: input.rating as number,
      at: (now ? now() : new Date()).toISOString(),
    };
    if (input.comment) record.comment = input.comment;
    await append(dir, record);
    if (sse) {
      sse.publishJson(FEEDBACK_SUBMITTED_EVENT, {
        id: record.id,
        orderId: record.orderId,
        rating: record.rating,
        at: record.at,
      });
    }
    return record;
  });
}

export async function listFeedback(dir: string): Promise<FeedbackRecord[]> {
  return readAll(dir);
}

export async function getFeedbackForOrder(orderId: string, dir: string): Promise<FeedbackRecord | undefined> {
  const all = await readAll(dir);
  return all.find((r) => r.orderId === orderId);
}

// -- HTTP handler -----------------------------------------------------------
// POST /api/feedback { orderId, rating, comment? } -> 201 { feedback }
// GET  /api/feedback?orderId=... -> 200 { feedback } | 404
interface ReqLike {
  method: string;
  url: string;
  [Symbol.asyncIterator]?: () => AsyncIterator<Buffer>;
}
interface ResLike {
  writeHead: (status: number, headers: Record<string, string>) => void;
  end: (payload?: string) => void;
}

function sendJson(res: ResLike, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: ReqLike): Promise<unknown> {
  if (!req[Symbol.asyncIterator]) return {};
  const chunks: Buffer[] = [];
  for await (const chunk of req as unknown as AsyncIterable<Buffer>) chunks.push(chunk);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new FeedbackError("invalid JSON body", 400);
  }
}

export async function handleFeedback(
  req: ReqLike,
  res: ResLike,
  deps: { dir: string; book?: unknown; sse?: { publishJson: (e: string, p: unknown) => void } },
): Promise<void> {
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "POST" && url.pathname === "/api/feedback") {
      const body = (await readBody(req)) as FeedbackInput;
      const record = await submitFeedback(body, deps);
      sendJson(res, 201, { status: "ok", feedback: record });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/feedback") {
      const orderId = url.searchParams.get("orderId") ?? "";
      const record = orderId ? await getFeedbackForOrder(orderId, deps.dir) : undefined;
      if (!record) {
        sendJson(res, 404, { status: "error", error: "no feedback for this order" });
        return;
      }
      sendJson(res, 200, { status: "ok", feedback: record });
      return;
    }
    sendJson(res, 404, { status: "error", error: "not found" });
  } catch (err) {
    const status = err instanceof FeedbackError ? err.status : 500;
    sendJson(res, status, { status: "error", error: (err as Error).message });
  }
}
