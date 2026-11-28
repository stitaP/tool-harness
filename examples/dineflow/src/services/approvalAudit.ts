// US04112: Manager approval void and discount audit log.
// Immutable, append-only audit records for every approved (or rejected) void and
// discount, built on the ManagerApprovalGate from US0415 and persisted as JSONL
// under the data folder (same store as the rest of the project, src/lib/jsonStore.ts).
// Adapted from the owner's earlier project's per-order audit timeline
// (oat-and-ember-bakes/src/modules/orderHub.ts): one record per event, never mutated.

import {
  type ApprovalAction,
  type ApprovalRequest,
  ManagerApprovalGate,
} from '../modules/managerApproval.ts';
import * as fs from 'fs';
import { appendJsonlAtomic, filePathFor, getDataDir } from '../lib/jsonStore.ts';

/** Read a JSONL file as parsed objects; missing or empty file yields []. */
function readJsonl<T>(dir: string, name: string): T[] {
  try {
    const raw = fs.readFileSync(filePathFor(dir, name), 'utf8');
    return raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l) as T);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

export const AUDIT_FILE = 'approval-audit.jsonl';

/** One immutable audit record. Records are only ever appended, never edited or removed. */
export interface ApprovalAuditRecord {
  seq: number;
  at: string; // ISO timestamp of the decision
  action: ApprovalAction; // 'discount' | 'void' | ...
  requestId: string; // the approval request this record belongs to
  billId: string;
  amountMinor: number; // amount affected, in minor units (0 when not applicable)
  requestedBy: string; // cashier who asked
  approver: string; // manager who decided (approver ID)
  decision: 'approved' | 'rejected';
  note?: string;
}

export interface RecordApprovalInput {
  gate: ManagerApprovalGate;
  requestId: string;
  decision: 'approved' | 'rejected';
  approver: string; // approver ID
  at?: string; // ISO timestamp; defaults to now
  note?: string;
}

export interface AuditQuery {
  billId?: string;
  action?: ApprovalAction;
  approver?: string;
  requestId?: string;
  from?: string; // ISO timestamp, inclusive
  to?: string; // ISO timestamp, inclusive
}

/** In-memory audit log: append-only, seq-numbered, mirroring the OrderHub timeline pattern. */
export class ApprovalAuditLog {
  readonly records: ApprovalAuditRecord[] = [];
  private seq = 0;
  private readonly dataDir: string;
  private readonly file: string;

  constructor(dataDir: string = getDataDir(), file: string = AUDIT_FILE) {
    this.dataDir = dataDir;
    this.file = file;
    // Replay persisted records so the log survives restarts and stays append-only.
    for (const r of readJsonl<ApprovalAuditRecord>(this.dataDir, this.file)) {
      this.records.push(r);
      if (r.seq > this.seq) this.seq = r.seq;
    }
  }

  /**
   * Record a manager decision on an approval request. Pulls bill, amount, action and
   * requester from the gate's request so the audit record cannot disagree with it.
   */
  record(input: RecordApprovalInput): ApprovalAuditRecord {
    const req = input.gate.requests.find((r) => r.id === input.requestId);
    if (!req) throw new Error(`unknown approval request ${input.requestId}`);
    if (req.status !== 'pending' && req.status !== input.decision) {
      throw new Error(`approval request ${input.requestId} is already ${req.status}`);
    }
    if (!input.approver.trim()) throw new Error('the approver (manager ID) is required');
    const amountMinor = Number(req.payload.amountMinor ?? 0);
    const record: ApprovalAuditRecord = {
      seq: ++this.seq,
      at: input.at ?? new Date().toISOString(),
      action: req.action,
      requestId: req.id,
      billId: req.billId,
      amountMinor: Number.isFinite(amountMinor) ? amountMinor : 0,
      requestedBy: req.requestedBy,
      approver: input.approver,
      decision: input.decision,
      ...(input.note ? { note: input.note } : {}),
    };
    this.records.push(record);
    appendJsonlAtomic(this.dataDir, this.file, record);
    return { ...record };
  }

  /** Audit query for manager review: filter by bill, action, approver, request or time range. */
  query(q: AuditQuery = {}): ApprovalAuditRecord[] {
    return this.records
      .filter((r) => (q.billId ? r.billId === q.billId : true))
      .filter((r) => (q.action ? r.action === q.action : true))
      .filter((r) => (q.approver ? r.approver === q.approver : true))
      .filter((r) => (q.requestId ? r.requestId === q.requestId : true))
      .filter((r) => (q.from ? r.at >= q.from : true))
      .filter((r) => (q.to ? r.at <= q.to : true))
      .map((r) => ({ ...r }));
  }

  /** Undo path: drop the in-memory records (the persisted JSONL is the durable copy). */
  clear(): void {
    this.records.length = 0;
    this.seq = 0;
  }
}

/**
 * Convenience flow: request -> manager decides with PIN -> audit record written.
 * Returns the audit record for an approved (or rejected) request, or the gate errors.
 */
export function recordManagerApproval(args: {
  gate: ManagerApprovalGate;
  log: ApprovalAuditLog;
  action: ApprovalAction;
  billId: string;
  requestedBy: string;
  payload: Record<string, unknown>;
  pin: string;
  approver: string; // approver ID
  decision?: 'approved' | 'rejected';
  note?: string;
  at?: string;
}) {
  const decision = args.decision ?? 'approved';
  const req = args.gate.request({
    action: args.action,
    billId: args.billId,
    requestedBy: args.requestedBy,
    payload: args.payload,
  });
  if (!req.ok || !req.value) return { ok: false as const, errors: req.errors };
  const decided = args.gate.decide(req.value.id, args.pin, decision, args.approver, args.note ?? '');
  if (!decided.ok || !decided.value) return { ok: false as const, errors: decided.errors };
  const record = args.log.record({
    gate: args.gate,
    requestId: req.value.id,
    decision,
    approver: args.approver,
    at: args.at,
    note: args.note,
  });
  return { ok: true as const, errors: [] as string[], request: decided.value as ApprovalRequest, audit: record };
}
