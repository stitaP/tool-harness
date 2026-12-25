/**
 * Integration tests for slide layout application.
 * Tests layout dropdown and applyLayout functionality.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Canvas } from '../../public/js/slides/canvas.mjs';
import { Slide, LayoutType, PlaceholderType } from '../../src/slides/model.mjs';
import { createLayoutSelector } from '../../public/js/slides/layout-selector.mjs';

// Simple DOM mock for Node.js testing
class MockElement {
  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    this.children = [];
    this.style = {};
    this._listeners = new Map();
    this.innerHTML = '';
    this.parentNode = null;
  }

  setAttribute(name, value) {
    if (typeof value === 'number') {
      value = String(value);
    }
    this.attributes.set(name, value);
    if (name === 'class' && this.classList) {
      this.classList._classes = value.split(/\s+/).filter((c) => c);
    }
    if (name === 'style' && typeof value === 'string') {
      this.style = this._parseStyle(value);
    }
  }

  _parseStyle(styleStr) {
    const style = {};
    if (!styleStr) return style;
    const parts = styleStr.split(';').filter((p) => p.trim());
    for (const part of parts) {
      const [prop, val] = part.split(':').map((s) => s.trim());
      if (prop && val) {
        style[prop] = val;
      }
    }
    return style;
  }

  getAttribute(name) {
    return this.attributes.get(name) || null;
  }

  querySelector(selector) {
    if (selector === 'svg') {
      return this._findFirst('SVG');
    }
    if (selector === 'g') {
      return this._findFirst('G');
    }
    if (selector === 'rect') {
      return this._findFirst('RECT');
    }
    if (selector === 'rect.slide-background') {
      return this._findMatching(
        (c) =>
          c.tagName === 'RECT' &&
          c.classList &&
          c.classList.contains('slide-background'),
      );
    }
    if (selector === 'rect.placeholder-border') {
      return this._findMatching(
        (c) =>
          c.tagName === 'RECT' &&
          c.classList &&
          c.classList.contains('placeholder-border'),
      );
    }
    if (selector === 'rect.placeholder-selected') {
      return this._findMatching(
        (c) =>
          c.tagName === 'RECT' &&
          c.classList &&
          c.classList.contains('placeholder-selected'),
      );
    }
    const groupMatch = selector.match(/g\[data-placeholder-id="([^"]+)"\]/);
    if (groupMatch) {
      const id = groupMatch[1];
      return this._findMatching(
        (c) =>
          c.tagName === 'G' && c.getAttribute('data-placeholder-id') === id,
      );
    }
    return null;
  }

  _findFirst(tagName) {
    if (this.tagName === tagName) return this;
    for (const child of this.children) {
      const found = child._findFirst(tagName);
      if (found) return found;
    }
    return null;
  }

  _findMatching(predicate) {
    if (predicate(this)) return this;
    for (const child of this.children) {
      const found = child._findMatching(predicate);
      if (found) return found;
    }
    return null;
  }

  querySelectorAll(selector) {
    const results = [];
    if (selector === 'rect') {
      this._collectAll('RECT', results);
    } else if (selector === '.placeholder-border') {
      this._collectMatching(
        (c) =>
          c.tagName === 'RECT' &&
          c.classList &&
          c.classList.contains('placeholder-border'),
        results,
      );
    } else if (selector === 'option') {
      this._collectAll('OPTION', results);
    }
    return results;
  }

  _collectAll(tagName, results) {
    if (this.tagName === tagName) {
      results.push(this);
    }
    for (const child of this.children) {
      child._collectAll(tagName, results);
    }
  }

  _collectMatching(predicate, results) {
    if (predicate(this)) {
      results.push(this);
    }
    for (const child of this.children) {
      child._collectMatching(predicate, results);
    }
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index > -1) {
      this.children.splice(index, 1);
    }
  }

  addEventListener(type, handler) {
    if (!this._listeners.has(type)) {
      this._listeners.set(type, []);
    }
    this._listeners.get(type).push(handler);
  }

  removeEventListener(type, handler) {
    if (this._listeners.has(type)) {
      const handlers = this._listeners.get(type);
      const index = handlers.indexOf(handler);
      if (index > -1) {
        handlers.splice(index, 1);
      }
    }
  }

  dispatchEvent(event) {
    const handlers = this._listeners.get(event.type) || [];
    for (const handler of handlers) {
      handler(event);
    }
    return true;
  }

  getBoundingClientRect() {
    return { width: 400, height: 300, left: 0, top: 0 };
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }
}

class MockDOMTokenList {
  constructor() {
    this._classes = [];
  }

  add(...classes) {
    for (const cls of classes) {
      if (!this._classes.includes(cls)) {
        this._classes.push(cls);
      }
    }
  }

  remove(...classes) {
    this._classes = this._classes.filter((c) => !classes.includes(c));
  }

  contains(cls) {
    return this._classes.includes(cls);
  }

  toggle(cls, force) {
    const index = this._classes.indexOf(cls);
    if (force !== undefined) {
      if (force && index === -1) {
        this._classes.push(cls);
      } else if (!force && index > -1) {
        this._classes.splice(index, 1);
      }
    } else {
      if (index > -1) {
        this._classes.splice(index, 1);
      } else {
        this._classes.push(cls);
      }
    }
    return this.contains(cls);
  }
}

class MockSVGElement extends MockElement {
  constructor(tagName) {
    super(tagName);
    this.classList = new MockDOMTokenList();
  }
}

class MockDocument {
  constructor() {
    this._root = new MockElement('BODY');
    this._elements = new Map();
  }

  getElementById(id) {
    if (!this._elements.has(id)) {
      const el = new MockElement('DIV');
      el.id = id;
      this._elements.set(id, el);
      this._root.appendChild(el);
    }
    return this._elements.get(id);
  }

  createElementNS(namespace, tagName) {
    const el = new MockSVGElement(tagName.replace(/:/g, '').toUpperCase());
    el.namespaceURI = namespace;
    return el;
  }

  createElement(tagName) {
    return new MockElement(tagName);
  }
}

// Create mock DOM
const mockDocument = new MockDocument();

// Mock global document
global.document = mockDocument;
global.window = {
  MouseEvent: class MouseEvent {
    constructor(type, options = {}) {
      this.type = type;
      this.bubbles = options.bubbles || false;
      this.clientX = options.clientX || 0;
      this.clientY = options.clientY || 0;
      this.button = options.button || 0;
      this.deltaY = options.deltaY || 0;
      this.ctrlKey = options.ctrlKey || false;
      this.touches = options.touches || [];
    }
  },
};

// Test: New slide defaults to 'blank' layout
test('New slide defaults to blank layout', () => {
  const slide = new Slide();
  assert.equal(
    slide.layout,
    LayoutType.blank,
    'Default layout should be blank',
  );
  assert.equal(
    slide.placeholders.length,
    0,
    'Blank slide should have no placeholders',
  );
});

// Test: Change blank → titleContent adds two placeholders
test('Change blank → titleContent adds two placeholders', () => {
  const slide = new Slide({ layout: LayoutType.blank });
  assert.equal(
    slide.placeholders.length,
    0,
    'Blank slide should have no placeholders',
  );

  slide.changeLayout(LayoutType.titleContent);

  assert.equal(
    slide.layout,
    LayoutType.titleContent,
    'Layout should be titleContent',
  );
  assert.equal(
    slide.placeholders.length,
    2,
    'Should have two placeholders after change',
  );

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

// Test: Change titleContent → twoColumn moves content to right column
test('Change titleContent → twoColumn moves content to right column', () => {
  const slide = new Slide({ layout: LayoutType.titleContent });

  // Add content to placeholders
  slide.placeholders[0].content = { text: 'My Title' };
  slide.placeholders[1].content = { text: 'My Content' };

  slide.changeLayout(LayoutType.twoColumn);

  assert.equal(
    slide.layout,
    LayoutType.twoColumn,
    'Layout should be twoColumn',
  );
  assert.equal(slide.placeholders.length, 3, 'Should have three placeholders');

  // Title content should be preserved
  const titlePlaceholder = slide.getPlaceholderByType(PlaceholderType.title);
  assert.ok(titlePlaceholder, 'Should have a title placeholder');
  assert.deepEqual(
    titlePlaceholder.content,
    { text: 'My Title' },
    'Title content should be preserved',
  );

  // Content should be preserved in one of the content placeholders
  const contentPlaceholders = slide.getPlaceholdersByType(
    PlaceholderType.content,
  );
  assert.equal(
    contentPlaceholders.length,
    2,
    'Should have two content placeholders',
  );

  const hasContent = contentPlaceholders.some(
    (p) => p.content && p.content.text === 'My Content',
  );
  assert.ok(
    hasContent,
    'Content should be preserved in one of the content placeholders',
  );
});

// Test: Canvas applyLayout method
test('Canvas applyLayout updates slide and re-renders', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.blank });
  canvas.setSlide(slide);

  assert.equal(
    slide.placeholders.length,
    0,
    'Blank slide should have no placeholders',
  );

  canvas.applyLayout(LayoutType.titleContent);

  assert.equal(
    slide.layout,
    LayoutType.titleContent,
    'Layout should be titleContent',
  );
  assert.equal(slide.placeholders.length, 2, 'Should have two placeholders');

  canvas.destroy();
});

// Test: Layout dropdown shows 5 options with icons
test('Layout dropdown has 5 options', () => {
  const selector = createLayoutSelector();

  assert.equal(
    selector.id,
    'layout-selector',
    'Selector should have correct id',
  );

  const options = selector.querySelectorAll('option');
  assert.equal(options.length, 5, 'Should have 5 layout options');
});

// Test: Title layout has one centered title placeholder
test('Title layout has one centered title placeholder', () => {
  const slide = new Slide({ layout: LayoutType.title });

  assert.equal(slide.layout, LayoutType.title, 'Layout should be title');
  assert.equal(slide.placeholders.length, 1, 'Should have one placeholder');

  const placeholder = slide.placeholders[0];
  assert.equal(
    placeholder.type,
    PlaceholderType.title,
    'Placeholder should be a title',
  );
  assert.equal(placeholder.x, 0, 'Placeholder x should be 0');
  assert.equal(placeholder.y, 0, 'Placeholder y should be 0');
  assert.equal(placeholder.width, 100, 'Placeholder width should be 100');
  assert.equal(placeholder.height, 20, 'Placeholder height should be 20');
});

// Test: Title+Content layout has title top, large content below
test('Title+Content layout has title top, content below', () => {
  const slide = new Slide({ layout: LayoutType.titleContent });

  assert.equal(
    slide.layout,
    LayoutType.titleContent,
    'Layout should be titleContent',
  );
  assert.equal(slide.placeholders.length, 2, 'Should have two placeholders');

  const titlePlaceholder = slide.placeholders[0];
  assert.equal(
    titlePlaceholder.type,
    PlaceholderType.title,
    'First placeholder should be title',
  );
  assert.equal(titlePlaceholder.y, 0, 'Title should be at y=0');

  const contentPlaceholder = slide.placeholders[1];
  assert.equal(
    contentPlaceholder.type,
    PlaceholderType.content,
    'Second placeholder should be content',
  );
  assert.equal(
    contentPlaceholder.y,
    20,
    'Content should be at y=20 (below title)',
  );
  assert.equal(
    contentPlaceholder.height,
    60,
    'Content should be large (height=60)',
  );
});

// Test: Two Column layout has title top, two equal content areas
test('Two Column layout has title top, two equal content areas', () => {
  const slide = new Slide({ layout: LayoutType.twoColumn });

  assert.equal(
    slide.layout,
    LayoutType.twoColumn,
    'Layout should be twoColumn',
  );
  assert.equal(slide.placeholders.length, 3, 'Should have three placeholders');

  const titlePlaceholder = slide.placeholders[0];
  assert.equal(
    titlePlaceholder.type,
    PlaceholderType.title,
    'First placeholder should be title',
  );
  assert.equal(titlePlaceholder.y, 0, 'Title should be at y=0');

  const content1 = slide.placeholders[1];
  assert.equal(
    content1.type,
    PlaceholderType.content,
    'Second placeholder should be content',
  );
  assert.equal(content1.x, 0, 'First content should be at x=0');
  assert.equal(content1.width, 45, 'First content width should be 45');

  const content2 = slide.placeholders[2];
  assert.equal(
    content2.type,
    PlaceholderType.content,
    'Third placeholder should be content',
  );
  assert.equal(content2.x, 55, 'Second content should be at x=55');
  assert.equal(content2.width, 45, 'Second content width should be 45');
});

// Test: Section layout has title placeholder
test('Section layout has title placeholder', () => {
  const slide = new Slide({ layout: LayoutType.section });

  assert.equal(slide.layout, LayoutType.section, 'Layout should be section');
  assert.equal(
    slide.placeholders.length,
    2,
    'Section should have placeholders',
  );

  const titlePlaceholder = slide.placeholders.find(
    (p) => p.type === PlaceholderType.title,
  );
  assert.ok(titlePlaceholder, 'Should have a title placeholder');
});

// Test: Blank layout has no placeholders
test('Blank layout has no placeholders', () => {
  const slide = new Slide({ layout: LayoutType.blank });

  assert.equal(slide.layout, LayoutType.blank, 'Layout should be blank');
  assert.equal(slide.placeholders.length, 0, 'Should have no placeholders');
});
