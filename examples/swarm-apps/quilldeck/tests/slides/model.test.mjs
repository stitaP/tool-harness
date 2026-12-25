/**
 * Unit tests for slide model and layout definitions.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Slide,
  Layout,
  Placeholder,
  LayoutType,
  PlaceholderType,
  LAYOUTS,
} from '../../src/slides/model.mjs';

test('Slide model exports', () => {
  assert.ok(Slide, 'Slide class should be exported');
  assert.ok(Layout, 'Layout class should be exported');
  assert.ok(Placeholder, 'Placeholder class should be exported');
  assert.ok(LayoutType, 'LayoutType enum should be exported');
  assert.ok(PlaceholderType, 'PlaceholderType enum should be exported');
  assert.ok(LAYOUTS, 'LAYOUTS object should be exported');
});

test('LayoutType enum has all required values', () => {
  assert.equal(LayoutType.title, 'title');
  assert.equal(LayoutType.titleContent, 'titleContent');
  assert.equal(LayoutType.twoColumn, 'twoColumn');
  assert.equal(LayoutType.section, 'section');
  assert.equal(LayoutType.blank, 'blank');
});

test('PlaceholderType enum has all required values', () => {
  assert.equal(PlaceholderType.title, 'title');
  assert.equal(PlaceholderType.body, 'body');
  assert.equal(PlaceholderType.content, 'content');
  assert.equal(PlaceholderType.image, 'image');
  assert.equal(PlaceholderType.chart, 'chart');
  assert.equal(PlaceholderType.table, 'table');
  assert.equal(PlaceholderType.media, 'media');
});

test('new Slide({layout: "title"}) has one title placeholder', () => {
  const slide = new Slide({ layout: LayoutType.title });

  assert.equal(slide.layout, LayoutType.title, 'Layout should be title');
  assert.equal(slide.placeholders.length, 1, 'Should have one placeholder');

  const titlePlaceholder = slide.placeholders[0];
  assert.equal(
    titlePlaceholder.type,
    PlaceholderType.title,
    'Placeholder should be a title',
  );
});

test('new Slide({layout: "twoColumn"}) has title + two content placeholders', () => {
  const slide = new Slide({ layout: LayoutType.twoColumn });

  assert.equal(
    slide.layout,
    LayoutType.twoColumn,
    'Layout should be twoColumn',
  );
  assert.equal(slide.placeholders.length, 3, 'Should have three placeholders');

  const types = slide.placeholders.map((p) => p.type);
  assert.equal(
    types[0],
    PlaceholderType.title,
    'First placeholder should be title',
  );
  assert.equal(
    types[1],
    PlaceholderType.content,
    'Second placeholder should be content',
  );
  assert.equal(
    types[2],
    PlaceholderType.content,
    'Third placeholder should be content',
  );
});

test('new Slide({layout: "titleContent"}) has title + content placeholders', () => {
  const slide = new Slide({ layout: LayoutType.titleContent });

  assert.equal(
    slide.layout,
    LayoutType.titleContent,
    'Layout should be titleContent',
  );
  assert.equal(slide.placeholders.length, 2, 'Should have two placeholders');

  const types = slide.placeholders.map((p) => p.type);
  assert.equal(
    types[0],
    PlaceholderType.title,
    'First placeholder should be title',
  );
  assert.equal(
    types[1],
    PlaceholderType.content,
    'Second placeholder should be content',
  );
});

test('new Slide({layout: "section"}) has title + content placeholders', () => {
  const slide = new Slide({ layout: LayoutType.section });

  assert.equal(slide.layout, LayoutType.section, 'Layout should be section');
  assert.equal(slide.placeholders.length, 2, 'Should have two placeholders');

  const types = slide.placeholders.map((p) => p.type);
  assert.equal(
    types[0],
    PlaceholderType.title,
    'First placeholder should be title',
  );
  assert.equal(
    types[1],
    PlaceholderType.content,
    'Second placeholder should be content',
  );
});

test('new Slide({layout: "blank"}) has no placeholders', () => {
  const slide = new Slide({ layout: LayoutType.blank });

  assert.equal(slide.layout, LayoutType.blank, 'Layout should be blank');
  assert.equal(slide.placeholders.length, 0, 'Should have no placeholders');
});

test('Changing layout preserves content where placeholder types match', () => {
  // Create a slide with titleContent layout
  const slide = new Slide({ layout: LayoutType.titleContent });

  // Add content to the title placeholder
  slide.placeholders[0].content = { text: 'My Title' };
  slide.placeholders[1].content = { text: 'My Content' };

  // Change to twoColumn layout
  slide.changeLayout(LayoutType.twoColumn);

  assert.equal(
    slide.layout,
    LayoutType.twoColumn,
    'Layout should be twoColumn',
  );

  // Title content should be preserved
  const titlePlaceholder = slide.getPlaceholderByType(PlaceholderType.title);
  assert.ok(titlePlaceholder, 'Should have a title placeholder');
  assert.deepEqual(
    titlePlaceholder.content,
    { text: 'My Title' },
    'Title content should be preserved',
  );

  // Content placeholder should have preserved content
  const contentPlaceholders = slide.getPlaceholdersByType(
    PlaceholderType.content,
  );
  assert.equal(
    contentPlaceholders.length,
    2,
    'Should have two content placeholders',
  );

  // At least one content placeholder should have content
  const hasContent = contentPlaceholders.some(
    (p) => p.content && p.content.text === 'My Content',
  );
  assert.ok(
    hasContent,
    'Content should be preserved in one of the content placeholders',
  );
});

test('Slide has default values for optional properties', () => {
  const slide = new Slide({ layout: LayoutType.title });

  assert.ok(slide.id, 'Should have an id');
  assert.equal(slide.background, null, 'Background should default to null');
  assert.equal(slide.notes, '', 'Notes should default to empty string');
  assert.deepEqual(
    slide.transitions,
    [],
    'Transitions should default to empty array',
  );
  assert.deepEqual(
    slide.animations,
    [],
    'Animations should default to empty array',
  );
});

test('Slide can be serialized and deserialized', () => {
  const original = new Slide({ layout: LayoutType.titleContent });
  original.placeholders[0].content = { text: 'Test Title' };
  original.placeholders[1].content = { text: 'Test Body' };
  original.notes = 'Test notes';
  original.background = { color: 'blue' };

  const json = original.toJSON();
  const restored = Slide.fromJSON(json);

  assert.equal(restored.layout, original.layout, 'Layout should match');
  assert.equal(restored.notes, original.notes, 'Notes should match');
  assert.equal(
    restored.background.color,
    original.background.color,
    'Background should match',
  );
  assert.equal(
    restored.placeholders[0].content.text,
    'Test Title',
    'Title content should match',
  );
  assert.equal(
    restored.placeholders[1].content.text,
    'Test Body',
    'Body content should match',
  );
});

test('Placeholder can be serialized and deserialized', () => {
  const original = new Placeholder(
    'test-1',
    PlaceholderType.content,
    10,
    20,
    30,
    40,
  );
  original.content = { text: 'Hello' };

  const json = original.toJSON();
  const restored = Placeholder.fromJSON(json);

  assert.equal(restored.id, original.id, 'ID should match');
  assert.equal(restored.type, original.type, 'Type should match');
  assert.equal(restored.x, original.x, 'X should match');
  assert.equal(restored.y, original.y, 'Y should match');
  assert.equal(restored.width, original.width, 'Width should match');
  assert.equal(restored.height, original.height, 'Height should match');
  assert.deepEqual(restored.content, original.content, 'Content should match');
});

test('Layout can be serialized and deserialized', () => {
  const original = LAYOUTS[LayoutType.title];

  const json = original.toJSON();
  const restored = Layout.fromJSON(json);

  assert.equal(restored.id, original.id, 'ID should match');
  assert.equal(restored.name, original.name, 'Name should match');
  assert.equal(
    restored.placeholders.length,
    original.placeholders.length,
    'Placeholder count should match',
  );
});
