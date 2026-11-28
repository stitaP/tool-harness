/**
 * US0415: Discounts and complimentary items need a manager PIN before they are applied.
 *
 * Adapted from the example project's refund-intake.ts (US0175, oat-and-ember-bakes):
 * a cashier's action becomes a *request* that waits for a person's approval; nothing is
 * applied until a manager approves it with a valid PIN. Every decision is written to an
 * audit log so discounts and complimentary items are controlled and auditable.
 *
 * Spec lines: 37 (cashier POS: discounts with manager approval), 74 (discounts and
 * complimentary items need a manager PIN), 131 (refunds wait for a person's approval).
 *
 * The manager PIN and the approval policy (expiry, retry limit) are owner inputs and are
 * NOT in this card or the spec: they stay TODO_OWNER placeholders until the owner gives them.
 */
import { TODO_OWNER, isPlaceholder } from './roles.ts';

/** Actions that are gated behind manager approval. */
export type ApprovalAction = 'discount' | 'complimentary' | 'refund' | 'void';

export const APPROVAL_ACTIONS: ApprovalAction[] = ['discount', 'complimentary', 'refund', 'void'];

export function isApprovalAction(value: unknown): value is ApprovalAction {
  return typeof value === 'string' && (APPROVAL_ACTIONS as string[]).includes(value);
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired';

/**
 * A manager approval request. `payload` differs by action at the data-model level:
 * - discount:      { kind: 'percent', percent } or { kind: 'amount', amountMinor }
 * - complimentary: { itemId, quantity } — the item is served free, not a price cut
 * - refund / void: { amountMinor, reason }
 */
export interface ApprovalRequest {
  id: string;
  action: ApprovalAction;
  billId: string;
  requestedBy: string; // cashier account id/name
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  createdAt: string;
  decidedBy?: string;
  decidedAt?: string;
  expiresAt?: string;
  note?: string;
}

/** One audit record — the schema the review flag asked for. */
export interface AuditEvent {
  seq: number;
  at: string;
  type:
    | 'approval_requested'
    | 'approval_granted'
    | 'approval_denied'
    | 'approval_expired'
    | 'discount_applied'
    | 'complimentary_applied'
    | 'pin_locked';
  requestId?: string;
  action?: ApprovalAction;
  billId?: string;
  actor: string; // who did it (cashier or manager)
  detail?: Record<string, unknown>;
}

export interface ManagerApprovalPolicy {
  /** Manager PIN. TODO_OWNER: the real PIN comes from the owner, never from this repo. */
  managerPin: string;
  /** How long an approval stays valid (ms). TODO_OWNER: approval expiry policy. */
  approvalTtlMs: number;
  /** Failed PIN attempts before the gate locks for this request. TODO_OWNER: PIN retry policy. */
  maxPinAttempts: number;
}

/** Defaults while the owner has not given the real policy values. */
export const DEFAULT_POLICY: ManagerApprovalPolicy = {
  managerPin: `TODO_OWNER: ${'manager PIN'}`,
  approvalTtlMs: 10 * 60 * 1000, // 10 minutes
  maxPinAttempts: 3,
};

export interface GateResult<T> {
  ok: boolean;
  errors: string[];
  value?: T;
}

/**
 * The gate. A cashier calls `request(...)` and then `apply(...)`; `apply` refuses to
 * touch the bill until an approved (and not expired) request exists for it.
 */
export class ManagerApprovalGate {
  readonly requests: ApprovalRequest[] = [];
  readonly auditLog: AuditEvent[] = [];
  private seq = 0;
  private auditSeq = 0;
  private pinAttempts = new Map<string, number>();
  private policy: ManagerApprovalPolicy;
  private now: () => Date;

  constructor(policy: Partial<ManagerApprovalPolicy> = {}, now: () => Date = () => new Date()) {
    this.policy = { ...DEFAULT_POLICY, ...policy };
    this.now = now;
  }

  get pinIsPlaceholder(): boolean {
    return isPlaceholder(this.policy.managerPin);
  }

  /** Step 1: the cashier asks for approval. Nothing is applied yet. */
  request(args: {
    action: ApprovalAction;
    billId: string;
    requestedBy: string;
    payload: Record<string, unknown>;
  }): GateResult<ApprovalRequest> {
    const errors: string[] = [];
    if (!isApprovalAction(args.action)) errors.push(`unknown action ${String(args.action)}`);
    if (!args.billId.trim()) errors.push('a bill id is required');
    if (!args.requestedBy.trim()) errors.push('the requesting cashier must be named');
    const v = validatePayload(args.action, args.payload);
    errors.push(...v);
    if (errors.length) return { ok: false, errors };
    const created = this.now();
    const r: ApprovalRequest = {
      id: `AP-${String(++this.seq).padStart(5, '0')}`,
      action: args.action,
      billId: args.billId,
      requestedBy: args.requestedBy,
      payload: { ...args.payload },
      status: 'pending',
      createdAt: created.toISOString(),
      expiresAt: new Date(created.getTime() + this.policy.approvalTtlMs).toISOString(),
    };
    this.requests.push(r);
    this.audit('approval_requested', r, args.requestedBy, { payload: r.payload });
    return { ok: true, errors: [], value: { ...r } };
  }

  /** Step 2: a manager approves (or rejects) with the PIN. Returns the decision. */
  decide(id: string, pin: string, decision: 'approved' | 'rejected', by: string, note = ''): GateResult<ApprovalRequest> {
    const r = this.find(id);
    if (r.status !== 'pending') return { ok: false, errors: [`${id} is already ${r.status}`] };
    if (!by.trim()) return { ok: false, errors: ['the approving manager must be named'] };
    if (this.isLocked(id)) {
      return { ok: false, errors: [`too many wrong PIN attempts for ${id}: the gate is locked, ask the owner to reset it`] };
    }
    if (pin !== this.policy.managerPin) {
      const n = (this.pinAttempts.get(id) ?? 0) + 1;
      this.pinAttempts.set(id, n);
      if (n >= this.policy.maxPinAttempts) this.audit('pin_locked', r, by, { attempts: n });
      return { ok: false, errors: [`wrong manager PIN for ${id} (attempt ${n} of ${this.policy.maxPinAttempts})`] };
    }
    this.pinAttempts.delete(id);
    Object.assign(r, {
      status: decision,
      decidedBy: by,
      decidedAt: this.now().toISOString(),
      ...(note ? { note } : {}),
    });
    this.audit(decision === 'approved' ? 'approval_granted' : 'approval_denied', r, by, { note });
    return { ok: true, errors: [], value: { ...r } };
  }

  /**
   * Step 3: the cashier applies the action to the bill. BLOCKED unless a matching
   * request is approved and not expired. This is the cashier UI/API gate.
   */
  apply<T extends { id: string }>(
    bill: T,
    action: ApprovalAction,
    requestedBy: string,
    applyFn: (bill: T, r: ApprovalRequest) => void,
  ): GateResult<T> {
    const r = this.requests.find(
      (x) => x.billId === bill.id && x.action === action && x.requestedBy === requestedBy,
    );
    if (!r) return { ok: false, errors: [`no manager approval request for ${action} on bill ${bill.id}: blocked`] };
    if (r.status === 'pending') return { ok: false, errors: [`${r.id} is still pending manager approval: blocked`] };
    if (r.status === 'rejected') return { ok: false, errors: [`${r.id} was rejected by ${r.decidedBy ?? 'a manager'}: blocked`] };
    if (r.status === 'expired' || (r.expiresAt !== undefined && new Date(r.expiresAt) <= this.now())) {
      if (r.status !== 'expired') {
        r.status = 'expired';
        this.audit('approval_expired', r, requestedBy);
      }
      return { ok: false, errors: [`${r.id} has expired: ask the manager again: blocked`] };
    }
    applyFn(bill, r);
    this.audit(action === 'discount' ? 'discount_applied' : 'complimentary_applied', r, requestedBy, {
      payload: r.payload,
      approvedBy: r.decidedBy,
    });
    return { ok: true, errors: [], value: bill };
  }

  /** Convenience: apply a percent or amount discount to a bill total (minor units). */
  applyDiscount(
    bill: { id: string; totalMinor: number; discountMinor?: number },
    percent: number,
    requestedBy: string,
  ): GateResult<{ id: string; totalMinor: number; discountMinor: number }> {
    const req = this.request({ action: 'discount', billId: bill.id, requestedBy, payload: { kind: 'percent', percent } });
    if (!req.ok || !req.value) return { ok: false, errors: req.errors };
    const applied = this.apply(bill, 'discount', requestedBy, (b, r) => {
      const p = Number(r.payload.percent);
      const cut = Math.round((b.totalMinor * p) / 100);
      b.discountMinor = (b.discountMinor ?? 0) + cut;
      b.totalMinor = b.totalMinor - cut;
    });
    if (!applied.ok) return applied;
    return { ok: true, errors: [], value: { id: bill.id, totalMinor: bill.totalMinor, discountMinor: bill.discountMinor ?? 0 } };
  }

  /** Convenience: mark items complimentary (free) on a bill. */
  applyComplimentary(
    bill: { id: string; compedItemIds?: string[] },
    itemId: string,
    quantity: number,
    requestedBy: string,
  ): GateResult<{ id: string; compedItemIds: string[] }> {
    const req = this.request({
      action: 'complimentary',
      billId: bill.id,
      requestedBy,
      payload: { itemId, quantity },
    });
    if (!req.ok || !req.value) return { ok: false, errors: req.errors };
    const applied = this.apply(bill, 'complimentary', requestedBy, (b, r) => {
      const id = String(r.payload.itemId);
      const qty = Number(r.payload.quantity);
      b.compedItemIds = [...(b.compedItemIds ?? []), ...Array.from({ length: qty }, () => id)];
    });
    if (!applied.ok) return applied;
    return { ok: true, errors: [], value: { id: bill.id, compedItemIds: bill.compedItemIds ?? [] } };
  }

  pending(): ApprovalRequest[] {
    return this.requests.filter((r) => r.status === 'pending').map((r) => ({ ...r }));
  }

  find(id: string): ApprovalRequest {
    const r = this.requests.find((x) => x.id === id);
    if (!r) throw new Error(`unknown approval request ${id}`);
    return r;
  }

  private isLocked(id: string): boolean {
    return (this.pinAttempts.get(id) ?? 0) >= this.policy.maxPinAttempts;
  }

  private audit(
    type: AuditEvent['type'],
    r: ApprovalRequest,
    actor: string,
    detail?: Record<string, unknown>,
  ): void {
    this.auditLog.push({
      seq: ++this.auditSeq,
      at: this.now().toISOString(),
      type,
      ...(r ? { requestId: r.id, action: r.action, billId: r.billId } : {}),
      actor,
      ...(detail ? { detail } : {}),
    });
  }
}

/** Validate the action-specific payload (discount vs complimentary differ here). */
export function validatePayload(action: ApprovalAction, payload: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (action === 'discount') {
    if (payload.kind === 'percent') {
      const p = Number(payload.percent);
      if (!Number.isFinite(p) || p <= 0 || p > 100) errors.push('discount percent must be > 0 and <= 100');
    } else if (payload.kind === 'amount') {
      const a = Number(payload.amountMinor);
      if (!Number.isFinite(a) || a <= 0) errors.push('discount amountMinor must be > 0');
    } else {
      errors.push("discount payload needs kind 'percent' or 'amount'");
    }
  } else if (action === 'complimentary') {
    if (!String(payload.itemId ?? '').trim()) errors.push('complimentary needs an itemId');
    const q = Number(payload.quantity ?? 1);
    if (!Number.isFinite(q) || q <= 0) errors.push('complimentary quantity must be > 0');
  } else {
    if (!String(payload.reason ?? '').trim()) errors.push(`${action} needs a reason`);
  }
  return errors;
}

export { TODO_OWNER };
