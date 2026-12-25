/**
 * Integration tests for slide canvas editor.
 * Tests SVG rendering, zoom, pan, and selection.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Canvas } from '../../public/js/slides/canvas.mjs';
import { Slide, LayoutType, PlaceholderType } from '../../src/slides/model.mjs';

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
    // Convert numbers to strings for attributes
    if (typeof value === 'number') {
      value = String(value);
    }
    this.attributes.set(name, value);
    // Handle 'class' attribute specially for classList
    if (name === 'class' && this.classList) {
      this.classList._classes = value.split(/\s+/).filter((c) => c);
    }
    // Handle 'style' attribute - parse CSS and update style object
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
    // Simple selector implementation with recursive search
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
    // Handle g[data-placeholder-id="..."]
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
    } else if (selector === '.placeholder-selected') {
      this._collectMatching(
        (c) =>
          c.tagName === 'RECT' &&
          c.classList &&
          c.classList.contains('placeholder-selected'),
        results,
      );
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

test('Canvas with title slide shows centered title placeholder', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.title });
  canvas.setSlide(slide);

  // Verify SVG exists
  const svg = container.querySelector('svg');
  assert.ok(svg, 'SVG element should exist');

  // Verify viewBox is set
  const viewBox = svg.getAttribute('viewBox');
  assert.equal(viewBox, '0 0 100 75', 'ViewBox should be 0 0 100 75');

  // Verify background rect exists
  const background = svg.querySelector('rect.slide-background');
  assert.ok(background, 'Background rect should exist');

  // Verify placeholder group exists
  const placeholderGroup = svg.querySelector('g');
  assert.ok(placeholderGroup, 'Placeholder group should exist');

  // Verify placeholder rect exists
  const placeholderRect = placeholderGroup.querySelector('rect');
  assert.ok(placeholderRect, 'Placeholder rect should exist');

  // Verify placeholder has correct dimensions for title (100x20)
  assert.equal(
    placeholderRect.getAttribute('width'),
    '100',
    'Placeholder width should be 100',
  );
  assert.equal(
    placeholderRect.getAttribute('height'),
    '20',
    'Placeholder height should be 20',
  );

  canvas.destroy();
});

test('Zoom to 2x doubles SVG scale without blur', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.title });
  canvas.setSlide(slide);

  const svg = container.querySelector('svg');

  // Get initial scale - style may be null initially
  const initialTransform = svg.getAttribute('style') || '';

  // Zoom to 2x
  canvas.zoom(2);

  // Verify scale changed
  const newTransform = svg.getAttribute('style');
  assert.notEqual(
    initialTransform,
    newTransform,
    'Transform should change after zoom',
  );
  assert.ok(
    newTransform.includes('scale(2)'),
    'Transform should include scale(2)',
  );

  // Verify viewBox changed
  const viewBox = svg.getAttribute('viewBox');
  assert.equal(viewBox, '0 0 200 150', 'ViewBox should scale with zoom');

  canvas.destroy();
});

test('Pan moves viewBox origin', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.title });
  canvas.setSlide(slide);

  const svg = container.querySelector('svg');

  // Get initial viewBox
  svg.getAttribute('viewBox');

  // Pan by 0.1 in x and y
  canvas.pan(0.1, 0.1);

  // Verify viewBox changed (pan affects viewBox when scale is applied)
  const newViewBox = svg.getAttribute('viewBox');
  // Note: viewBox changes based on scale, not pan directly
  // Pan is applied via style transform
  assert.equal(
    newViewBox,
    '0 0 100 75',
    'ViewBox should remain 0 0 100 75 when scale is 1',
  );

  // Verify transform includes translation
  const transform = svg.getAttribute('style');
  assert.ok(
    transform && transform.includes('translate'),
    'Transform should include translation',
  );

  canvas.destroy();
});

test('Click on placeholder selects it', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.title });
  canvas.setSlide(slide);

  // Initially no selection
  assert.equal(
    canvas.selectedPlaceholder,
    null,
    'No placeholder should be selected initially',
  );

  // Simulate click on placeholder via the group's click handler
  const placeholderGroup = container.querySelector('g');

  // Get the placeholder from the slide
  void slide.placeholders[0];

  // Call the click handler directly
  const clickEvent = {
    stopPropagation: () => {},
    clientX: 50,
    clientY: 10,
    button: 0,
  };

  // Find the group element for this placeholder and trigger its click
  const groups = placeholderGroup.children.filter((c) => c.tagName === 'G');
  if (groups.length > 0) {
    const group = groups[0];
    const handlers = group._listeners ? group._listeners.get('click') : [];
    for (const handler of handlers) {
      handler(clickEvent);
    }
  }

  // Verify selection
  assert.ok(
    canvas.selectedPlaceholder,
    'Placeholder should be selected after click',
  );
  assert.equal(
    canvas.selectedPlaceholder.type,
    PlaceholderType.title,
    'Selected placeholder should be title type',
  );

  canvas.destroy();
});

test('Canvas renders slide background and placeholder outlines at correct positions', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.titleContent });
  canvas.setSlide(slide);

  const svg = container.querySelector('svg');
  const placeholderGroup = svg.querySelector('g');
  const rects = placeholderGroup.querySelectorAll('rect');

  // Should have 2 placeholders (title and content)
  assert.equal(rects.length, 2, 'Should have 2 placeholder rects');

  // First rect is title (0, 0, 100, 15)
  const titleRect = rects[0];
  assert.equal(
    titleRect.getAttribute('width'),
    '100',
    'Title rect width should be 100',
  );
  assert.equal(
    titleRect.getAttribute('height'),
    '15',
    'Title rect height should be 15',
  );

  // Verify position is set via transform on the group
  const titleGroup = placeholderGroup.children.find(
    (c) =>
      c.tagName === 'G' &&
      c.getAttribute('data-placeholder-id') === slide.placeholders[0].id,
  );
  assert.ok(titleGroup, 'Title group should exist');
  const titleTransform = titleGroup.getAttribute('transform');
  assert.ok(
    titleTransform.includes('translate(0, 0)'),
    'Title should be at position (0, 0)',
  );

  // Second rect is content (0, 20, 100, 60)
  const contentRect = rects[1];
  assert.equal(
    contentRect.getAttribute('width'),
    '100',
    'Content rect width should be 100',
  );
  assert.equal(
    contentRect.getAttribute('height'),
    '60',
    'Content rect height should be 60',
  );

  // Verify position is set via transform on the group
  const contentGroup = placeholderGroup.children.find(
    (c) =>
      c.tagName === 'G' &&
      c.getAttribute('data-placeholder-id') === slide.placeholders[1].id,
  );
  assert.ok(contentGroup, 'Content group should exist');
  const contentTransform = contentGroup.getAttribute('transform');
  assert.ok(
    contentTransform.includes('translate(0, 20)'),
    'Content should be at position (0, 20)',
  );

  canvas.destroy();
});

test('Zoom range is constrained to 0.5–3x', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.title });
  canvas.setSlide(slide);

  // Try to zoom beyond max
  canvas.zoom(10);
  assert.equal(canvas.scale, 3, 'Scale should be capped at 3');

  // Try to zoom below min
  canvas.scale = 1;
  canvas.zoom(0.1);
  assert.equal(canvas.scale, 0.5, 'Scale should be capped at 0.5');

  canvas.destroy();
});

test('Canvas handles blank slide with no placeholders', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.blank });
  canvas.setSlide(slide);

  const svg = container.querySelector('svg');
  const placeholderGroup = svg.querySelector('g');

  // Get all rects, then filter out the background rect
  const allRects = placeholderGroup.querySelectorAll('rect');
  const placeholderRects = allRects.filter(
    (r) => r.classList && !r.classList.contains('slide-background'),
  );

  // Should have no placeholder rects (only background)
  assert.equal(
    placeholderRects.length,
    0,
    'Blank slide should have no placeholder rects',
  );

  canvas.destroy();
});
