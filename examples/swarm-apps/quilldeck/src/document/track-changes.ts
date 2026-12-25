/**
 * QuillDeck track changes: recording of insert/delete revisions.
 *
 * Recording-only step (accept/reject and multiple authors are deferred):
 * the manager records insert/delete operations with unique change IDs and
 * timestamps while enabled, and exposes render helpers that produce the
 * visual marks used by the editor (underline for insertions, strikethrough
 * for deletions).
 *
 * The serialization pattern (plain records + toJSON/fromJSON) follows the
 * document model in src/document/model.ts, which itself follows the GridSight
 * workbook model (module:gridsight/src/grid/workbook.ts).
 */

/** Type of a tracked change. */
export type ChangeType = 'insert' | 'delete';

/** A single recorded change. */
export interface ChangeRecord {
  /** Unique ID of this change (tc-1, tc-2, …). */
  changeId: string;
  /** Whether text was inserted or deleted. */
  type: ChangeType;
  /** The text that was inserted or deleted. */
  text: string;
  /** Creation time as epoch milliseconds. */
  timestamp: number;
  /** Optional character offset in the document where the change happened. */
  position?: number;
}

/** JSON shape of a change record (same fields; kept for round-trip). */
export type SerializedChange = ChangeRecord;

/** Default CSS class for insertion marks. */
export const INSERT_CLASS = 'tc-insert';
/** Default CSS class for deletion marks. */
export const DELETE_CLASS = 'tc-delete';

/** Options accepted by the TrackChangesManager constructor. */
export interface TrackChangesOptions {
  /** Prefix for generated change IDs (default 'tc'). */
  idPrefix?: string;
  /** Clock used for timestamps; injectable for tests. Default Date.now. */
  now?: () => number;
}

/**
 * Records insert/delete operations while track changes is enabled.
 *
 * Algorithm designed from scratch, no external dependency: an ordered list of
 * ChangeRecord entries with monotonically increasing unique IDs.
 */
export class TrackChangesManager {
  private enabled = false;
  private changes: ChangeRecord[] = [];
  private nextId = 1;
  private readonly idPrefix: string;
  private readonly now: () => number;

  constructor(options: TrackChangesOptions = {}) {
    this.idPrefix = options.idPrefix ?? 'tc';
    this.now = options.now ?? (() => Date.now());
  }

  /** Turn track changes on. */
  enable(): void {
    this.enabled = true;
  }

  /** Turn track changes off. */
  disable(): void {
    this.enabled = false;
  }

  /** Whether track changes is currently on. */
  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Record an insertion. Returns the created ChangeRecord, or null when track
   * changes is disabled (the edit is then not marked).
   */
  recordInsert(text: string, position?: number): ChangeRecord | null {
    return this.record('insert', text, position);
  }

  /**
   * Record a deletion. Returns the created ChangeRecord, or null when track
   * changes is disabled (the edit is then not marked).
   */
  recordDelete(text: string, position?: number): ChangeRecord | null {
    return this.record('delete', text, position);
  }

  private record(type: ChangeType, text: string, position?: number): ChangeRecord | null {
    if (!this.enabled) {
      return null;
    }
    const change: ChangeRecord = {
      changeId: `${this.idPrefix}-${this.nextId}`,
      type,
      text,
      timestamp: this.now(),
    };
    if (position !== undefined) {
      change.position = position;
    }
    this.nextId += 1;
    this.changes.push(change);
    return change;
  }

  /** All recorded changes, in recording order (defensive copy). */
  getChanges(): ChangeRecord[] {
    return this.changes.map((change) => ({ ...change }));
  }

  /** Look up one change by ID, or undefined. */
  getChange(changeId: string): ChangeRecord | undefined {
    const found = this.changes.find((change) => change.changeId === changeId);
    return found ? { ...found } : undefined;
  }

  /** Number of recorded changes. */
  get count(): number {
    return this.changes.length;
  }

  /** Forget all recorded changes (IDs keep increasing so IDs stay unique). */
  clear(): void {
    this.changes = [];
  }

  /** Serialize all changes (for saving alongside the document). */
  toJSON(): SerializedChange[] {
    return this.changes.map((change) => ({ ...change }));
  }

  /** Restore changes from serialized data. */
  static fromJSON(data: unknown): TrackChangesManager {
    const manager = new TrackChangesManager();
    if (!Array.isArray(data)) {
      return manager;
    }
    for (const entry of data) {
      if (!entry || typeof entry !== 'object') continue;
      const raw = entry as Partial<ChangeRecord>;
      if (typeof raw.changeId !== 'string' || (raw.type !== 'insert' && raw.type !== 'delete')) {
        continue;
      }
      const change: ChangeRecord = {
        changeId: raw.changeId,
        type: raw.type,
        text: typeof raw.text === 'string' ? raw.text : '',
        timestamp: typeof raw.timestamp === 'number' ? raw.timestamp : Date.now(),
      };
      if (typeof raw.position === 'number') {
        change.position = raw.position;
      }
      // Keep internal list in sync without disturbing the ID counter.
      manager.changes.push(change);
    }
    return manager;
  }
}

/** Options for building a visual change mark. */
export interface MarkOptions {
  /** CSS class for insertions (default INSERT_CLASS). */
  insertClass?: string;
  /** CSS class for deletions (default DELETE_CLASS). */
  deleteClass?: string;
}

/** Attributes used on rendered change marks. */
export const CHANGE_ID_ATTRIBUTE = 'data-change-id';
export const CHANGE_TYPE_ATTRIBUTE = 'data-change-type';

/**
 * Build the attributes a rendered change mark element must carry.
 * Shared by the editor renderer (public/js/editor.mjs) and tests.
 */
export function markAttributes(change: Pick<ChangeRecord, 'changeId' | 'type'>, options: MarkOptions = {}): {
  class: string;
  [CHANGE_ID_ATTRIBUTE]: string;
  [CHANGE_TYPE_ATTRIBUTE]: ChangeType;
} {
  const cssClass =
    change.type === 'insert'
      ? (options.insertClass ?? INSERT_CLASS)
      : (options.deleteClass ?? DELETE_CLASS);
  return {
    class: cssClass,
    [CHANGE_ID_ATTRIBUTE]: change.changeId,
    [CHANGE_TYPE_ATTRIBUTE]: change.type,
  };
}

/**
 * Render a change mark as an HTML span string, e.g.
 * `<span class="tc-insert" data-change-id="tc-1" data-change-type="insert">new</span>`.
 * Text is HTML-escaped.
 */
export function renderChangeMark(change: ChangeRecord, options: MarkOptions = {}): string {
  const attrs = markAttributes(change, options);
  const escaped = escapeHtml(change.text);
  return `<span class="${attrs.class}" ${CHANGE_ID_ATTRIBUTE}="${attrs[CHANGE_ID_ATTRIBUTE]}" ${CHANGE_TYPE_ATTRIBUTE}="${attrs[CHANGE_TYPE_ATTRIBUTE]}">${escaped}</span>`;
}

/** Escape HTML special characters in text content. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
