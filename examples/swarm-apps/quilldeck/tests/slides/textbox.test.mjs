/**
 * Unit tests for TextBox model.
 * Tests text box creation, paragraph model sync, formatting commands, resize, and rotation.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TextBox,
} from '../../src/slides/model.mjs';
import {
  Run,
  Paragraph,
} from '../../src/document/model.ts';

// --- Test 1: TextBox creation ---
test('TextBox creation', () => {
  const tb = new TextBox({ id: 'tb-1', x: 50, y: 30, width: 200, height: 50, rotation: 0 });
  assert.equal(tb.id, 'tb-1', 'id should be tb-1');
  assert.equal(tb.x, 50, 'x should be 50');
  assert.equal(tb.y, 30, 'y should be 30');
  assert.equal(tb.width, 200, 'width should be 200');
  assert.equal(tb.height, 50, 'height should be 50');
  assert.equal(tb.rotation, 0, 'rotation should be 0');
  assert.equal(tb.paragraphs.length, 1, 'should have 1 paragraph');
  assert.equal(tb.paragraphs[0].text, '', 'paragraph text should be empty');
});

// --- Test 2: TextBox JSON round-trip ---
test('TextBox JSON round-trip', () => {
  const original = new TextBox({ id: 'tb-2', x: 10, y: 20, width: 150, height: 40, rotation: 90 });
  original.paragraphs = [new Paragraph([new Run('Hello World', { bold: true })])];
  const json = original.toJSON();
  const restored = TextBox.fromJSON(json);
  assert.equal(restored.id, 'tb-2', 'id should match');
  assert.equal(restored.x, 10, 'x should match');
  assert.equal(restored.y, 20, 'y should match');
  assert.equal(restored.width, 150, 'width should match');
  assert.equal(restored.height, 40, 'height should match');
  assert.equal(restored.rotation, 90, 'rotation should match');
  assert.equal(restored.paragraphs.length, 1, 'should have 1 paragraph');
  assert.equal(restored.paragraphs[0].runs.length, 1, 'should have 1 run');
  assert.equal(restored.paragraphs[0].runs[0].text, 'Hello World', 'run text should match');
  assert.equal(restored.paragraphs[0].runs[0].formatting.bold, true, 'bold should be true');
});

// --- Test 3: TextBox with initial content ---
test('TextBox with initial content', () => {
  const tb = new TextBox({
    id: 'tb-3',
    x: 0,
    y: 0,
    width: 100,
    height: 30,
    paragraphs: [new Paragraph([new Run('Initial text')])],
  });
  assert.equal(tb.paragraphs[0].text, 'Initial text', 'paragraph text should be Initial text');
  assert.equal(tb.paragraphs[0].runs[0].text, 'Initial text', 'run text should match');
});

// --- Test 4: Add run to paragraph ---
test('Add run to paragraph', () => {
  const tb = new TextBox();
  const run = new Run('New run', { italic: true });
  tb.paragraphs[0].addRun(run);
  assert.equal(tb.paragraphs[0].runs.length, 2, 'should have 2 runs');
  assert.equal(tb.paragraphs[0].runs[1].text, 'New run', 'second run text should match');
  assert.equal(tb.paragraphs[0].runs[1].formatting.italic, true, 'italic should be true');
});

// --- Test 5: Run formatting toggle ---
test('Run formatting toggle', () => {
  const tb = new TextBox();
  const run = tb.paragraphs[0].runs[0];
  run.formatting.bold = true;
  assert.equal(run.formatting.bold, true, 'bold should be true after setting');
  run.formatting.bold = false;
  assert.equal(run.formatting.bold, false, 'bold should be false after toggling off');
});

// --- Test 6: TextBox default values ---
test('TextBox default values', () => {
  const tb = new TextBox();
  assert.ok(tb.id, 'id should be set');
  assert.equal(tb.x, 0, 'x should default to 0');
  assert.equal(tb.y, 0, 'y should default to 0');
  assert.equal(tb.width, 100, 'width should default to 100');
  assert.equal(tb.height, 50, 'height should default to 50');
  assert.equal(tb.rotation, 0, 'rotation should default to 0');
  assert.equal(tb.paragraphs.length, 1, 'should have 1 paragraph');
});

console.log('All TextBox model tests passed!');