// US04310: Operational stock purchase and supplier intake report.
// recordPurchase appends to data/purchases.jsonl and receives stock;
// recordWastage appends to data/wastage.jsonl and deducts stock (never below 0);
// intakeReport(from, to) returns purchase lines plus wastage totals.
import { promises as fs } from "node:fs";
import path from "node:path";
import { updateStock, type StockFile } from "./stock.ts";

export const PURCHASES_FILE = "purchases.jsonl";
export const WASTAGE_FILE = "wastage.jsonl";

export interface PurchaseRecord {
  id: string;
  supplierId: string;
  ingredientId: string;
  qty: number;
  unitCostInr: number;
  costInr: number;
  at: string;
}

export interface WastageRecord {
  id: string;
  ingredientId: string;
  qty: number;
  reason: string;
  at: string;
}

export interface IntakeLine {
  supplierId: string;
  ingredientId: string;
  qty: number;
  costInr: number;
}

export interface WastageTotal {
  ingredientId: string;
  qty: number;
}

export interface IntakeReport {
  from: string;
  to: string;
  purchases: IntakeLine[];
  wastage: WastageTotal[];
  totalCostInr: number;
  totalWastageQty: number;
}

// Per-file in-process lock (promise chain) so concurrent writers cannot lose updates.
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(key, next.catch(() => {}));
  return next;
}

async function writeTempThenRename(filePath: string, data: string): Promise<void> {
  const tmp = filePath + ".tmp";
  await fs.writeFile(tmp, data, "utf8");
  await fs.rename(tmp, filePath);
}

async function appendJsonl(dataDir: string, file: string, record: unknown): Promise<void> {
  const filePath = path.join(dataDir, file);
  await withLock(filePath, async () => {
    let existing = "";
    try {
      existing = await fs.readFile(filePath, "utf8");
    } catch {
      existing = "";
    }
    const line = JSON.stringify(record) + "\n";
    await writeTempThenRename(filePath, existing + line);
  });
}

async function readJsonl(dataDir: string, file: string): Promise<unknown[]> {
  const filePath = path.join(dataDir, file);
  return withLock(filePath, async () => {
    try {
      const text = await fs.readFile(filePath, "utf8");
      return text
        .split("\n")
        .filter((l) => l.trim().length > 0)
        .map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  });
}

function newId(prefix: string): string {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

export interface RecordPurchaseInput {
  supplierId: string;
  ingredientId: string;
  qty: number;
  unitCostInr: number;
  at?: string;
}

export async function recordPurchase(
  input: RecordPurchaseInput,
  dataDir = "data",
): Promise<PurchaseRecord> {
  if (!input.supplierId) throw new Error("supplierId is required");
  if (!input.ingredientId) throw new Error("ingredientId is required");
  if (!(input.qty > 0)) throw new Error("qty must be positive");
  if (!(input.unitCostInr >= 0)) throw new Error("unitCostInr must be >= 0");
  const record: PurchaseRecord = {
    id: newId("pur"),
    supplierId: input.supplierId,
    ingredientId: input.ingredientId,
    qty: input.qty,
    unitCostInr: input.unitCostInr,
    costInr: Math.round(input.qty * input.unitCostInr * 100) / 100,
    at: input.at ?? new Date().toISOString(),
  };
  await appendJsonl(dataDir, PURCHASES_FILE, record);
  // Receive stock: increase the ingredient's onHand via stock.ts's own
  // read-modify-write (updateStock runs inside stock.ts's per-file lock).
  await updateStock((stock: StockFile) => {
    const item = stock[record.ingredientId];
    if (!item) {
      throw new Error(`No stock record for ingredient "${record.ingredientId}"`);
    }
    return {
      ...stock,
      [record.ingredientId]: {
        ...item,
        onHand: Math.round((item.onHand + record.qty) * 1000) / 1000,
      },
    };
  }, dataDir);
  return record;
}

export interface RecordWastageInput {
  ingredientId: string;
  qty: number;
  reason: string;
  at?: string;
}

export async function recordWastage(
  input: RecordWastageInput,
  dataDir = "data",
): Promise<WastageRecord> {
  if (!input.ingredientId) throw new Error("ingredientId is required");
  if (!(input.qty > 0)) throw new Error("qty must be positive");
  if (!input.reason) throw new Error("reason is required");
  const record: WastageRecord = {
    id: newId("wst"),
    ingredientId: input.ingredientId,
    qty: input.qty,
    reason: input.reason,
    at: input.at ?? new Date().toISOString(),
  };
  // Deduct stock first (inside stock.ts's per-file lock); stock never goes
  // below 0 — reject and write nothing to wastage.jsonl in that case.
  await updateStock((stock: StockFile) => {
    const item = stock[record.ingredientId];
    if (!item) {
      throw new Error(`No stock record for ingredient "${record.ingredientId}"`);
    }
    if (item.onHand - record.qty < 0) {
      throw new Error(
        `Insufficient stock for ingredient "${record.ingredientId}": need ${record.qty} ${item.unit}, have ${item.onHand} ${item.unit}`,
      );
    }
    return {
      ...stock,
      [record.ingredientId]: {
        ...item,
        onHand: Math.round((item.onHand - record.qty) * 1000) / 1000,
      },
    };
  }, dataDir);
  await appendJsonl(dataDir, WASTAGE_FILE, record);
  return record;
}

export async function intakeReport(
  from: string,
  to: string,
  dataDir = "data",
): Promise<IntakeReport> {
  const fromTime = new Date(from).getTime();
  const toTime = new Date(to).getTime();
  if (Number.isNaN(fromTime) || Number.isNaN(toTime) || fromTime > toTime) {
    throw new Error("invalid report period: from/to must be ISO dates with from <= to");
  }
  const purchases = (await readJsonl(dataDir, PURCHASES_FILE)) as PurchaseRecord[];
  const wastage = (await readJsonl(dataDir, WASTAGE_FILE)) as WastageRecord[];
  const inRange = (at: string) => {
    const t = new Date(at).getTime();
    return t >= fromTime && t <= toTime;
  };
  const lines: IntakeLine[] = purchases
    .filter((p) => inRange(p.at))
    .map((p) => ({
      supplierId: p.supplierId,
      ingredientId: p.ingredientId,
      qty: p.qty,
      costInr: p.costInr,
    }));
  const wastageTotals = new Map<string, WastageTotal>();
  for (const w of wastage.filter((w) => inRange(w.at))) {
    const cur = wastageTotals.get(w.ingredientId) ?? {
      ingredientId: w.ingredientId,
      qty: 0,
    };
    cur.qty = Math.round((cur.qty + w.qty) * 1000) / 1000;
    wastageTotals.set(w.ingredientId, cur);
  }
  const totalCostInr = Math.round(lines.reduce((s, l) => s + l.costInr, 0) * 100) / 100;
  const totalWastageQty = Math.round(
    [...wastageTotals.values()].reduce((s, w) => s + w.qty, 0) * 1000,
  ) / 1000;
  return {
    from,
    to,
    purchases: lines,
    wastage: [...wastageTotals.values()],
    totalCostInr,
    totalWastageQty,
  };
}
