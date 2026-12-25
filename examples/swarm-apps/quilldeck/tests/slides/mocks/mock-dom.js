/**
 * Mock DOM for Node.js test environment.
 * 
 * Copied and adapted from canvas.integration.test.mjs patterns.
 * This mock provides document/window needed by image.mjs and other modules.
 */

class MockDOMTokenList {
  constructor() { this._classes = []; }
  add(...classes) { for (const c of classes) if (!this._classes.includes(c)) this._classes.push(c); }
  remove(...classes) { this._classes = this._classes.filter(c => !classes.includes(c)); }
  contains(cls) { return this._classes.includes(cls); }
}

class MockElement {
  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    this.children = [];
    this.style = {};
    this._listeners = new Map();
    this.innerHTML = '';
    this.parentNode = null;
    // dataset property for SVG elements
    this.dataset = {};
  }

  setAttribute(name, value) {
    if (typeof value === 'number') value = String(value);
    this.attributes.set(name, value);
    if (name === 'class' && this.classList) {
      this.classList._classes = value.split(/\s+/).filter(c => c);
    }
  }

  getAttribute(name) { return this.attributes.get(name) || null; }
  querySelector(selector) {
    if (selector === 'svg') return this._findFirst('SVG');
    if (selector === 'g') return this._findFirst('G');
    if (selector === 'rect') return this._findFirst('RECT');
    if (selector === 'image') return this._findFirst('IMAGE');
    const m = selector.match(/g\[data-placeholder-id="([^"]+)"\]/);
    if (m) {
      const id = m[1];
      return this._findMatching(c => c.tagName === 'G' && c.getAttribute('data-placeholder-id') === id);
    }
    return null;
  }
  querySelectorAll(selector) {
    const results = [];
    if (selector === 'rect') this._collectAll('RECT', results);
    else if (selector === 'image') this._collectAll('IMAGE', results);
    return results;
  }
  _findFirst(tagName) {
    if (this.tagName === tagName) return this;
    for (const child of this.children) { const found = child._findFirst(tagName); if (found) return found; }
    return null;
  }
  _findMatching(predicate) {
    if (predicate(this)) return this;
    for (const child of this.children) { const found = child._findMatching(predicate); if (found) return found; }
    return null;
  }
  _collectAll(tagName, results) {
    if (this.tagName === tagName) results.push(this);
    for (const child of this.children) child._collectAll(tagName, results);
  }
  _collectMatching(predicate, results) {
    if (predicate(this)) results.push(this);
    for (const child of this.children) child._collectMatching(predicate, results);
  }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i > -1) this.children.splice(i, 1);
  }
  addEventListener() {}
  removeEventListener() {}
  dispatchEvent() { return true; }
  getBoundingClientRect() { return { width: 400, height: 300, left: 0, top: 0 }; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
}

class MockSVGElement extends MockElement {
  constructor(tagName) { super(tagName); this.classList = new MockDOMTokenList(); this.getBBox = () => ({ width: 0, height: 0 }); }
}

// Mock Document class following canvas.integration.test.mjs patterns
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

// Set up global document/mock
global.document = new MockDocument();
global.window = {
  MouseEvent: class MouseEvent {
    constructor(t, o = {}) { this.type = t; this.bubbles = o.bubbles || false; this.clientX = o.clientX || 0; this.clientY = o.clientY || 0; this.button = o.button || 0; this.deltaY = o.deltaY || 0; this.ctrlKey = o.ctrlKey || false; this.touches = o.touches || []; }
  },
  Event: class Event {
    constructor(type, opts = {}) { this.type = type; this.bubbles = opts.bubbles || false; }
  },
};
// Mock event storage and handlers for addEventListener/removeEventListener
global.document._eventListeners = new Map();
global.document.addEventListener = function(type, handler) {
  if (!this._eventListeners.has(type)) this._eventListeners.set(type, []);
  this._eventListeners.get(type).push(handler);
};
global.document.removeEventListener = function(type, handler) {
  if (!this._eventListeners.has(type)) return;
  let handlers = this._eventListeners.get(type);
  handlers = handlers.filter(h => h !== handler);
  if (handlers.length === 0) this._eventListeners.delete(type);
};
global.document.dispatchEvent = function(event) {
  if (!this._eventListeners.has(event.type)) return;
  const handlers = this._eventListeners.get(event.type);
  for (const handler of handlers) {
    handler(event);
  }
  return true;
};
