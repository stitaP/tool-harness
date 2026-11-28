// US0433: Raw stock records and recipe-driven stock deduction (epic MF043 / E4).
// Plain TypeScript module in src/modules/, no dependencies, JSON persistence
// under data/ via the shared jsonStore (US0401).
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 103: "Recipe per item (ingredient quantities), so every sale deducts stock."
//   line 162: "B --> S[Stock: recipe deduction]" — the bill-paid path calls
//              deductForSale (see src/modules/payments.ts recordPayment).
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/recipes.ts (US0433): recipeFor(itemId, variantId) gives the
//     ingredient quantities a sale deducts.
//   - src/modules/events.ts (US0401): SSEManager.publishJson("<domain>.<verb>")
//     for the stock.updated / stock.low live events.
//
// DECIDED (goldfish review, 2026-11-27):
//   - data/stock.json:
//     { [ingredientId]: { name, unit: "g"|"ml"|"pc", onHand, lowAt } }
//   - exports loadStock(dir?), deductForSale(lines) -> { deducted, low },
//     receive(ingredientId, qty), lowStock().
//   - All-or-nothing: one short ingredient -> nothing deducted, error naming it.
//   - Stock never goes below 0: reject with an error instead.
//   - data/stock.json has ONE writer (this module), write-to-temp-then-rename,
//     read-modify-write inside a per-file in-process lock (promise chain).
//   - Live events: publishes "stock.updated" and "stock.low" with the record id
//     and an ISO "at" in every payload.
//
// Owner inputs (never invented; TODO_OWNER placeholder until supplied):
//   - raw stock item names and units, opening stock quantities, low-stock
//     thresholds — asked on ticket US0433. data/stock.json ships with
//     placeholder ingredients only.

import * as fs from 'fs';
import * as path from 'path';
import {
  appendJsonlAtomic,
  DEFAULT_DATA_DIR,
  getDataDir,
  readJson,
  writeJsonAtomic,
} from '../lib/jsonStore.ts';
import {
  BASE_RECIPE_KEY,
  isIngredientUnit,
  loadRecipes,
  recipeFor,
  type IngredientUnit,
  type RecipeIngredient,
} from './recipes.ts';
import { createSSEManager, type SSEManager } from './events.ts';

// ---------------------------------------------------------------------------
// Schema.
// ---------------------------------------------------------------------------

export interface StockItem {
  name: string;
  unit: IngredientUnit;
  onHand: number;
  lowAt: number;
}

export function isStockItem(value: unknown): value is StockItem {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.name === 'string' &&
    isIngredientUnit(v.unit) &&
    typeof v.onHand === 'number' &&
    Number.isFinite(v.onHand) &&
    v.onHand >= 0 &&
    typeof v.lowAt === 'number' &&
    Number.isFinite(v.lowAt) &&
    v.lowAt >= 0
  );
}

/** stock.json shape: { [ingredientId]: StockItem } */
export type StockFile = Record<string, StockItem>;

export function isStockFile(value: unknown): value is StockFile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every(isStockItem);
}

// ---------------------------------------------------------------------------
// Persistence (data/stock.json — this module is its only writer).
// ---------------------------------------------------------------------------

export const STOCK_FILE = 'stock.json';

function dataDir(dir?: string): string {
  return dir ?? getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR });
}

export function loadStock(dir?: string): StockFile {
  const file = readJson<StockFile | null>(dataDir(dir), STOCK_FILE, null);
  if (file && isStockFile(file)) return file;
  return {};
}

export function saveStock(stock: StockFile, dir?: string): StockFile {
  writeJsonAtomic(dataDir(dir), STOCK_FILE, stock);
  return stock;
}

// Per-file in-process lock (promise chain) so two apps cannot lose an update.
let stockLock: Promise<unknown> = Promise.resolve();

function withStockLock<T>(fn: () => T): Promise<T> {
  const run = stockLock.then(fn, fn);
  stockLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Read-modify-write of data/stock.json inside the per-file lock. */
export function updateStock(
  mutator: (current: StockFile) => StockFile,
  dir?: string,
): Promise<StockFile> {
  return withStockLock(() => saveStock(mutator(loadStock(dir)), dir));
}

// ---------------------------------------------------------------------------
// Live events (SSEManager from src/modules/events.ts).
// ---------------------------------------------------------------------------

// Process-wide SSE manager for live events (created lazily; the console
// server owns the real one, this one is a no-op when no clients are attached).
let sse: SSEManager | null = null;
function emit(event: string, payload: Record<string, unknown>): void {
  try {
    sse ??= createSSEManager();
    sse.publishJson(event, { ...payload, at: new Date().toISOString() });
  } catch {
    // Live events are best-effort: stock state is the source of truth.
  }
}

// ---------------------------------------------------------------------------
// Sale lines and deduction.
// ---------------------------------------------------------------------------

export interface SaleLine {
  itemId: string;
  variantId?: string;
  qty: number;
}

export interface DeductionResult {
  /** ingredientId -> total quantity deducted across all lines. */
  deducted: Record<string, number>;
  /** ingredientIds whose onHand is at or below lowAt after the deduction. */
  low: string[];
}

/** Aggregate the recipe ingredients for a set of sale lines. */
export function ingredientsForSale(lines: SaleLine[], dir?: string): RecipeIngredient[] {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new Error('deductForSale requires a non-empty lines array');
  }
  const totals = new Map<string, RecipeIngredient>();
  for (const line of lines) {
    if (typeof line?.itemId !== 'string' || line.itemId.length === 0) {
      throw new Error('each sale line requires a non-empty itemId');
    }
    const qty = line.qty ?? 1;
    if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) {
      throw new Error(`sale line qty must be a positive number, got ${qty}`);
    }
    const variantId = line.variantId ?? undefined;
    const recipe = recipeFor(line.itemId, variantId, dir);
    for (const ing of recipe) {
      const key = `${ing.ingredientId}${ing.unit}`;
      const existing = totals.get(key);
      if (existing) existing.qty += ing.qty * qty;
      else totals.set(key, { ingredientId: ing.ingredientId, qty: ing.qty * qty, unit: ing.unit });
    }
  }
  return [...totals.values()];
}

/**
 * Deduct stock for a sale (called from the bill-paid path). All or nothing:
 * if any ingredient is short, nothing is deducted and the error names it.
 * Stock never goes below 0. Publishes stock.updated and stock.low.
 */
export function deductForSale(lines: SaleLine[], dir?: string): DeductionResult {
  const needed = ingredientsForSale(lines, dir);
  const stock = loadStock(dir);

  // Pre-check: every ingredient must exist and have enough on hand.
  for (const ing of needed) {
    const item = stock[ing.ingredientId];
    if (!item) {
      throw new Error(`No stock record for ingredient "${ing.ingredientId}" (needed ${ing.qty} ${ing.unit})`);
    }
    if (item.unit !== ing.unit) {
      throw new Error(
        `Unit mismatch for ingredient "${ing.ingredientId}": recipe needs ${ing.unit}, stock is in ${item.unit}`,
      );
    }
    if (item.onHand < ing.qty) {
      throw new Error(
        `Insufficient stock for ingredient "${ing.ingredientId}": need ${ing.qty} ${ing.unit}, have ${item.onHand} ${ing.unit}`,
      );
    }
  }

  // All checks passed: apply the deduction (never below 0).
  const next: StockFile = { ...stock };
  for (const ing of needed) {
    const item = next[ing.ingredientId];
    const onHand = item.onHand - ing.qty;
    if (onHand < 0) {
      throw new Error(`Stock for "${ing.ingredientId}" would go below 0`);
    }
    next[ing.ingredientId] = { ...item, onHand };
  }
  saveStock(next, dir);

  const deducted: Record<string, number> = {};
  for (const ing of needed) deducted[ing.ingredientId] = ing.qty;

  const low = lowStock(dir);
  const at = new Date().toISOString();
  emit('stock.updated', { saleId: `sale-${at}`, deducted, at });
  if (low.length > 0) emit('stock.low', { saleId: `sale-${at}`, low, at });
  return { deducted, low };
}

// ---------------------------------------------------------------------------
// Receiving stock and low-stock evaluation.
// ---------------------------------------------------------------------------

/** Add qty to an ingredient's onHand (creates nothing; unknown id throws). */
export function receive(ingredientId: string, qty: number, dir?: string): StockItem {
  if (typeof ingredientId !== 'string' || ingredientId.length === 0) {
    throw new Error('receive requires a non-empty ingredientId');
  }
  if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) {
    throw new Error(`receive qty must be a positive number, got ${qty}`);
  }
  const stock = loadStock(dir);
  const item = stock[ingredientId];
  if (!item) throw new Error(`No stock record for ingredient "${ingredientId}"`);
  const next: StockFile = {
    ...stock,
    [ingredientId]: { ...item, onHand: item.onHand + qty },
  };
  saveStock(next, dir);
  emit('stock.updated', { ingredientId, received: qty, onHand: item.onHand + qty, at: new Date().toISOString() });
  return next[ingredientId];
}

/** Ingredient ids whose onHand is at or below their lowAt threshold. */
export function lowStock(dir?: string): string[] {
  const stock = loadStock(dir);
  return Object.entries(stock)
    .filter(([, item]) => item.onHand <= item.lowAt)
    .map(([id]) => id)
    .sort();
}

/** Create/replace a stock record for a raw ingredient. */
export function setStockItem(
  ingredientId: string,
  item: { name: string; unit: IngredientUnit; onHand: number; lowAt: number },
  dir?: string,
): StockItem {
  if (typeof ingredientId !== 'string' || ingredientId.length === 0) {
    throw new Error('setStockItem requires a non-empty ingredientId');
  }
  if (!isStockItem(item)) {
    throw new Error(`Invalid stock item for "${ingredientId}": ${JSON.stringify(item)}`);
  }
  const stock = loadStock(dir);
  const next: StockFile = { ...stock, [ingredientId]: { ...item } };
  saveStock(next, dir);
  return next[ingredientId];
}

// ---------------------------------------------------------------------------
// Store keeper app operations (US0437): wastage, daily count, purchase requests.
// ---------------------------------------------------------------------------

/** Wastage reasons allowed by the goldfish review. */
export type WastageReason = 'spoiled' | 'expired' | 'spilled' | 'other';

export const WASTAGE_REASONS: readonly WastageReason[] = ['spoiled', 'expired', 'spilled', 'other'];

export function isWastageReason(value: unknown): value is WastageReason {
  return typeof value === 'string' && (WASTAGE_REASONS as readonly string[]).includes(value);
}

export interface WastageRecord {
  id: string;
  ingredientId: string;
  qty: number;
  reason: WastageReason;
  note?: string;
  at: string;
}

export function isWastageRecord(value: unknown): value is WastageRecord {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.ingredientId === 'string' &&
    typeof v.qty === 'number' &&
    Number.isFinite(v.qty) &&
    v.qty > 0 &&
    isWastageReason(v.reason) &&
    typeof v.at === 'string'
  );
}

export const WASTAGE_FILE = 'wastage.jsonl';

function readJsonlRecords<T>(dir: string, name: string, guard: (v: unknown) => v is T): T[] {
  const full = path.join(dir, name);
  if (!fs.existsSync(full)) return [];
  return fs
    .readFileSync(full, 'utf8')
    .split('\n')
    .filter((l: string) => l.trim().length > 0)
    .map((l: string) => JSON.parse(l) as unknown)
    .filter(guard);
}

/** Read all wastage records from data/wastage.jsonl. */
export function loadWastage(dir?: string): WastageRecord[] {
  try {
    return readJsonlRecords<WastageRecord>(dataDir(dir), WASTAGE_FILE, isWastageRecord);
  } catch {
    return [];
  }
}

let wastageLock: Promise<unknown> = Promise.resolve();
function withWastageLock<T>(fn: () => T): Promise<T> {
  const run = wastageLock.then(fn, fn);
  wastageLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Record wastage: deduct qty from onHand (never below 0 — rejects instead)
 * and append a record to data/wastage.jsonl. Publishes stock.updated,
 * stock.wastage and stock.low.
 */
export function wastage(
  ingredientId: string,
  qty: number,
  reason: WastageReason,
  note?: string,
  dir?: string,
): WastageRecord {
  if (typeof ingredientId !== 'string' || ingredientId.length === 0) {
    throw new Error('wastage requires a non-empty ingredientId');
  }
  if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) {
    throw new Error(`wastage qty must be a positive number, got ${qty}`);
  }
  if (!isWastageReason(reason)) {
    throw new Error(`wastage reason must be one of ${WASTAGE_REASONS.join(', ')}, got ${String(reason)}`);
  }
  const stock = loadStock(dir);
  const item = stock[ingredientId];
  if (!item) throw new Error(`No stock record for ingredient "${ingredientId}"`);
  if (item.onHand < qty) {
    throw new Error(
      `Insufficient stock for ingredient "${ingredientId}": wastage ${qty} ${item.unit}, have ${item.onHand} ${item.unit}`,
    );
  }
  const next: StockFile = {
    ...stock,
    [ingredientId]: { ...item, onHand: item.onHand - qty },
  };
  saveStock(next, dir);

  const record: WastageRecord = {
    id: `waste-${new Date().toISOString()}-${Math.random().toString(36).slice(2, 8)}`,
    ingredientId,
    qty,
    reason,
    ...(note ? { note } : {}),
    at: new Date().toISOString(),
  };
  appendJsonlAtomic(dataDir(dir), WASTAGE_FILE, record);

  emit('stock.updated', { ingredientId, wastage: qty, onHand: item.onHand - qty, at: record.at });
  emit('stock.wastage', { id: record.id, ingredientId, qty, reason, at: record.at });
  const low = lowStock(dir);
  if (low.length > 0) emit('stock.low', { wastageId: record.id, low, at: record.at });
  return record;
}

/**
 * Daily stock count: set an ingredient's onHand to the counted quantity.
 * Counted quantity may be any non-negative number (a count can be lower or
 * higher than the recorded onHand). Publishes stock.updated and stock.low.
 */
export function countStock(ingredientId: string, counted: number, dir?: string): StockItem {
  if (typeof ingredientId !== 'string' || ingredientId.length === 0) {
    throw new Error('countStock requires a non-empty ingredientId');
  }
  if (typeof counted !== 'number' || !Number.isFinite(counted) || counted < 0) {
    throw new Error(`countStock counted must be a non-negative number, got ${counted}`);
  }
  const stock = loadStock(dir);
  const item = stock[ingredientId];
  if (!item) throw new Error(`No stock record for ingredient "${ingredientId}"`);
  const next: StockFile = {
    ...stock,
    [ingredientId]: { ...item, onHand: counted },
  };
  saveStock(next, dir);
  const at = new Date().toISOString();
  emit('stock.updated', { ingredientId, counted, onHand: counted, at });
  const low = lowStock(dir);
  if (low.length > 0) emit('stock.low', { countId: `count-${at}`, low, at });
  return next[ingredientId];
}

// ---------------------------------------------------------------------------
// Purchase requests (data/purchase-requests.jsonl).
// ---------------------------------------------------------------------------

export interface PurchaseRequest {
  id: string;
  ingredientId: string;
  qty: number;
  status: 'open' | 'ordered' | 'received';
  note?: string;
  at: string;
}

export function isPurchaseRequest(value: unknown): value is PurchaseRequest {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.ingredientId === 'string' &&
    typeof v.qty === 'number' &&
    Number.isFinite(v.qty) &&
    v.qty > 0 &&
    (v.status === 'open' || v.status === 'ordered' || v.status === 'received') &&
    typeof v.at === 'string'
  );
}

export const PURCHASE_REQUESTS_FILE = 'purchase-requests.jsonl';

export function loadPurchaseRequests(dir?: string): PurchaseRequest[] {
  try {
    return readJsonlRecords<PurchaseRequest>(dataDir(dir), PURCHASE_REQUESTS_FILE, isPurchaseRequest);
  } catch {
    return [];
  }
}

let purchaseRequestLock: Promise<unknown> = Promise.resolve();
function withPurchaseRequestLock<T>(fn: () => T): Promise<T> {
  const run = purchaseRequestLock.then(fn, fn);
  purchaseRequestLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Create a purchase (reorder) request for an ingredient. The ingredient must
 * exist in stock; qty must be positive. Publishes stock.request.
 */
export function createPurchaseRequest(
  ingredientId: string,
  qty: number,
  note?: string,
  dir?: string,
): PurchaseRequest {
  if (typeof ingredientId !== 'string' || ingredientId.length === 0) {
    throw new Error('createPurchaseRequest requires a non-empty ingredientId');
  }
  if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) {
    throw new Error(`createPurchaseRequest qty must be a positive number, got ${qty}`);
  }
  const stock = loadStock(dir);
  if (!stock[ingredientId]) {
    throw new Error(`No stock record for ingredient "${ingredientId}"`);
  }
  const request: PurchaseRequest = {
    id: `pr-${new Date().toISOString()}-${Math.random().toString(36).slice(2, 8)}`,
    ingredientId,
    qty,
    status: 'open',
    ...(note ? { note } : {}),
    at: new Date().toISOString(),
  };
  appendJsonlAtomic(dataDir(dir), PURCHASE_REQUESTS_FILE, request);
  emit('stock.request', { id: request.id, ingredientId, qty, status: request.status, at: request.at });
  return request;
}

export { BASE_RECIPE_KEY };
