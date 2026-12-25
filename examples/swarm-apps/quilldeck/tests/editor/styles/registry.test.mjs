import test from 'node:test';
import assert from 'node:assert/strict';

import { Style } from '../../../src/editor/styles/Style.mjs';
import {
  BUILTIN_STYLES,
  StyleRegistry,
  registry,
  get,
  register,
  list,
  resolveInheritance,
} from '../../../src/editor/styles/registry.mjs';

const BUILTIN_NAMES = [
  'Normal',
  'Heading 1',
  'Heading 2',
  'Heading 3',
  'Title',
  'Quote',
  'Code',
];

test('Style class validates required properties and provides defaults', () => {
  const style = new Style({ name: 'My Style' });
  assert.equal(style.name, 'My Style');
  assert.equal(style.type, 'paragraph');
  assert.equal(style.basedOn, null);
  assert.equal(style.nextStyle, null);
  assert.equal(style.fontFamily, 'Calibri');
  assert.equal(style.fontSize, 11);
  assert.equal(style.color, '#000000');
  assert.equal(style.alignment, 'left');
  assert.equal(style.lineSpacing, 1.15);
  assert.deepEqual(style.runProperties, {});

  assert.throws(() => new Style({}), /name/i);
  assert.throws(() => new Style({ name: '' }), /name/i);
  assert.throws(() => new Style({ name: '   ' }), /name/i);
  assert.throws(() => new Style({ name: 'X', type: 'character' }), /type/i);
  assert.throws(() => new Style({ name: 'X', fontSize: 0 }), /fontSize/i);
  assert.throws(() => new Style({ name: 'X', fontSize: 'big' }), /fontSize/i);
  assert.throws(() => new Style({ name: 'X', color: 'red' }), /color/i);
  assert.throws(
    () => new Style({ name: 'X', alignment: 'middle' }),
    /alignment/i,
  );
  assert.throws(
    () => new Style({ name: 'X', lineSpacing: -1 }),
    /lineSpacing/i,
  );
  assert.throws(
    () => new Style({ name: 'X', runProperties: { bold: 'yes' } }),
    /bold/i,
  );
});

test('registry returns all seven built-in styles', () => {
  const names = list().map((style) => style.name);
  assert.deepEqual(names, BUILTIN_NAMES);
  assert.equal(BUILTIN_STYLES.length, 7);
  for (const name of BUILTIN_NAMES) {
    const style = get(name);
    assert.ok(style instanceof Style);
    assert.equal(style.type, 'paragraph');
    assert.equal(typeof style.fontFamily, 'string');
    assert.equal(typeof style.fontSize, 'number');
    assert.match(style.color, /^#[0-9A-Fa-f]{6}$/);
    assert.ok(['left', 'center', 'right', 'justify'].includes(style.alignment));
    assert.equal(typeof style.lineSpacing, 'number');
  }
});

test("get('Heading 1') returns style with fontSize 28pt, bold, color #2E3A59", () => {
  const heading1 = get('Heading 1');
  assert.equal(heading1.fontSize, 28);
  assert.equal(heading1.bold, true);
  assert.equal(heading1.color, '#2E3A59');
});

test("get('Code') returns style with fontFamily monospace, fontSize 10pt, background #F5F5F5", () => {
  const code = get('Code');
  assert.equal(code.fontFamily, 'monospace');
  assert.equal(code.fontSize, 10);
  assert.equal(code.background, '#F5F5F5');
  assert.equal(code.runProperties.background, '#F5F5F5');
});

test('custom style basedOn Normal inherits fontFamily unless overridden', () => {
  const local = new StyleRegistry([...BUILTIN_STYLES]);
  local.register({ name: 'Inherited', basedOn: 'Normal' });
  const inherited = local.resolveInheritance(local.get('Inherited'));
  assert.equal(inherited.fontFamily, get('Normal').fontFamily);
  assert.equal(inherited.fontSize, get('Normal').fontSize);
  assert.equal(inherited.color, get('Normal').color);

  local.register({
    name: 'Overridden',
    basedOn: 'Normal',
    fontFamily: 'Georgia',
  });
  const overridden = local.resolveInheritance(local.get('Overridden'));
  assert.equal(overridden.fontFamily, 'Georgia');
  assert.equal(overridden.fontSize, get('Normal').fontSize);
});

test('inheritance resolution merges child style properties over parent', () => {
  const local = new StyleRegistry([
    {
      name: 'Base',
      fontFamily: 'Arial',
      fontSize: 12,
      color: '#111111',
      alignment: 'left',
      lineSpacing: 1.0,
    },
    {
      name: 'Child',
      basedOn: 'Base',
      fontSize: 18,
      color: '#222222',
      runProperties: { bold: true },
    },
  ]);
  const resolved = local.resolveInheritance(local.get('Child'));
  assert.equal(resolved.fontFamily, 'Arial');
  assert.equal(resolved.fontSize, 18);
  assert.equal(resolved.color, '#222222');
  assert.equal(resolved.alignment, 'left');
  assert.equal(resolved.lineSpacing, 1.0);
  assert.equal(resolved.bold, true);
  assert.equal(resolved.name, 'Child');
  assert.equal(resolved.basedOn, 'Base');
});

test('invalid style name throws error', () => {
  assert.throws(() => get(''), /name/i);
  assert.throws(() => get('No Such Style'), /Unknown style/);
  assert.throws(() => register({ name: '' }), /name/i);
  assert.throws(() => new Style({ name: 42 }), /name/i);
});

test('register adds a style and list reflects it', () => {
  const local = new StyleRegistry([...BUILTIN_STYLES]);
  const before = local.list().length;
  const added = local.register({
    name: 'Callout',
    fontSize: 14,
    runProperties: { italic: true },
  });
  assert.equal(added.name, 'Callout');
  assert.equal(local.list().length, before + 1);
  assert.equal(local.get('Callout').fontSize, 14);
  assert.equal(local.get('Callout').italic, true);
});

test('module-level registry API is usable', () => {
  assert.ok(registry instanceof StyleRegistry);
  assert.equal(typeof get, 'function');
  assert.equal(typeof register, 'function');
  assert.equal(typeof list, 'function');
  assert.equal(typeof resolveInheritance, 'function');
  const resolved = resolveInheritance('Heading 1');
  assert.equal(resolved.name, 'Heading 1');
  assert.equal(resolved.fontSize, 28);
  assert.equal(resolved.bold, true);
});
