import test from 'node:test';
import assert from 'node:assert/strict';
import { UndoRedoManager, StateCommand } from '../../src/document/undo.ts';

function stateHistory(initial: string) {
  let value = initial;
  const history = new UndoRedoManager();
  return {
    history,
    get value() { return value; },
    change(after: string) {
      history.push(new StateCommand(value, after, (state) => { value = state; }));
    },
  };
}

test('typing hello world can be undone to empty and redone', () => {
  const editor = stateHistory('');
  editor.change('hello world');
  assert.equal(editor.value, 'hello world');
  assert.equal(editor.history.undo(), true);
  assert.equal(editor.value, '');
  assert.equal(editor.history.redo(), true);
  assert.equal(editor.value, 'hello world');
});

test('formatting, insertion and deletion use the same custom stack', () => {
  const editor = stateHistory('plain');
  editor.change('bold');
  editor.change('bold inserted');
  editor.change('inserted');
  assert.equal(editor.history.undoDepth, 3);
  editor.history.undo();
  assert.equal(editor.value, 'bold inserted');
  editor.history.undo();
  assert.equal(editor.value, 'bold');
  editor.history.redo();
  assert.equal(editor.value, 'bold inserted');
});

test('push clears redo branch and clear empties both stacks', () => {
  const editor = stateHistory('a');
  editor.change('b');
  editor.history.undo();
  assert.equal(editor.history.canRedo, true);
  editor.change('c');
  assert.equal(editor.history.canRedo, false);
  assert.equal(editor.history.redo(), false);
  editor.history.clear();
  assert.equal(editor.history.canUndo, false);
  assert.equal(editor.history.undo(), false);
});

test('Ctrl+Z and Ctrl+Y suppress native history and invoke custom history', () => {
  let listener: ((event: any) => void) | undefined;
  const target = {
    addEventListener(type: string, fn: (event: any) => void) {
      if (type === 'keydown') listener = fn;
    },
    removeEventListener() { listener = undefined; },
  };
  const editor = stateHistory('');
  editor.history.attachKeyboard(target);
  editor.change('hello world');
  let prevented = 0;
  listener!({ key: 'z', ctrlKey: true, preventDefault() { prevented++; } });
  assert.equal(editor.value, '');
  listener!({ key: 'y', ctrlKey: true, preventDefault() { prevented++; } });
  assert.equal(editor.value, 'hello world');
  assert.equal(prevented, 2);
  listener!({ key: 'f', ctrlKey: true, preventDefault() { prevented++; } });
  assert.equal(prevented, 2);
});

test('manager accepts GridSight-style undo as an unexecute alias', () => {
  let value = 0;
  const history = new UndoRedoManager();
  history.push({ execute() { value = 1; }, undo() { value = 0; } });
  history.undo();
  assert.equal(value, 0);
});
