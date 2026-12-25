/**
 * Document command history, adapted from GridSight's Command pattern.
 * GridSight's concrete commands are spreadsheet-specific; this module keeps
 * the execute/undo/redo lifecycle while using the document's `unexecute` API.
 */

export interface Command {
  execute(): unknown;
  unexecute?(): unknown;
  undo?(): unknown;
}

export interface KeyboardEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  preventDefault(): void;
}

export interface EventTargetLike {
  addEventListener(type: string, listener: (event: KeyboardEventLike) => void): void;
  removeEventListener?(type: string, listener: (event: KeyboardEventLike) => void): void;
}

/** A custom undo/redo stack. Pushing a new command clears the redo branch. */
export class UndoRedoManager {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private keyboardTarget?: EventTargetLike;
  private readonly keydown = (event: KeyboardEventLike): void => {
    if (event.altKey || (!event.ctrlKey && !event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) this.redo();
      else this.undo();
    } else if (key === 'y') {
      event.preventDefault();
      this.redo();
    }
  };

  constructor(options: { keyboardTarget?: EventTargetLike } = {}) {
    if (options.keyboardTarget) this.attachKeyboard(options.keyboardTarget);
  }

  push(command: Command, execute = true): Command {
    if (!command || typeof command.execute !== 'function') {
      throw new TypeError('A command must implement execute()');
    }
    if (typeof command.unexecute !== 'function' && typeof command.undo !== 'function') {
      throw new TypeError('A command must implement unexecute()');
    }
    if (execute) command.execute();
    this.undoStack.push(command);
    this.redoStack = [];
    return command;
  }

  undo(): boolean {
    const command = this.undoStack.pop();
    if (!command) return false;
    if (command.unexecute) command.unexecute();
    else command.undo!();
    this.redoStack.push(command);
    return true;
  }

  redo(): boolean {
    const command = this.redoStack.pop();
    if (!command) return false;
    command.execute();
    this.undoStack.push(command);
    return true;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }
  get undoDepth(): number { return this.undoStack.length; }
  get redoDepth(): number { return this.redoStack.length; }

  /** Suppress native browser undo/redo and route shortcuts through this stack. */
  attachKeyboard(target: EventTargetLike): this {
    this.detachKeyboard();
    this.keyboardTarget = target;
    target.addEventListener('keydown', this.keydown);
    return this;
  }

  detachKeyboard(): void {
    this.keyboardTarget?.removeEventListener?.('keydown', this.keydown);
    this.keyboardTarget = undefined;
  }
}

/** Snapshot command suitable for typing, formatting, insertion and deletion. */
export class StateCommand<T> implements Command {
  private readonly before: T;
  private readonly after: T;
  private readonly apply: (state: T) => void;

  constructor(before: T, after: T, apply: (state: T) => void) {
    this.before = before;
    this.after = after;
    this.apply = apply;
  }

  execute(): void { this.apply(this.after); }
  unexecute(): void { this.apply(this.before); }
}
