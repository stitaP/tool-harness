/**
 * Slide model and layout definitions for QuillDeck.
 * Defines Slide, Layout, Placeholder types and their configurations.
 * Reuses the Paragraph/Run model from src/document/model.ts
 */

import { Paragraph, Run } from '../document/model.ts';

// LayoutType enum
export const LayoutType = {
  title: 'title',
  titleContent: 'titleContent',
  twoColumn: 'twoColumn',
  section: 'section',
  blank: 'blank',
};

// PlaceholderType enum
export const PlaceholderType = {
  title: 'title',
  body: 'body',
  content: 'content',
  image: 'image',
  chart: 'chart',
  table: 'table',
  media: 'media',
};

// ShapeType enum
export const ShapeType = {
  rect: 'rect',
  ellipse: 'ellipse',
  line: 'line',
};

/**
 * Shape represents a basic drawing element on a slide.
 */
export class Shape {
  constructor(options = {}) {
    this.id = options.id || `shape-${Date.now()}`;
    this.type = options.type || 'rect';
    this.x = options.x || 0;
    this.y = options.y || 0;
    this.width = options.width || 100;
    this.height = options.height || 50;
    this.rotation = options.rotation || 0;
    this.fill = options.fill || 'none';
    this.stroke = options.stroke || '#000000';
    this.strokeWidth = options.strokeWidth || 1;
  }

  toJSON() {
    return {
      id: this.id,
      type: this.type,
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      rotation: this.rotation,
      fill: this.fill,
      stroke: this.stroke,
      strokeWidth: this.strokeWidth,
    };
  }

  static fromJSON(data) {
    return new Shape({
      id: data.id,
      type: data.type,
      x: data.x,
      y: data.y,
      width: data.width,
      height: data.height,
      rotation: data.rotation,
      fill: data.fill,
      stroke: data.stroke,
      strokeWidth: data.strokeWidth,
    });
  }

  /**
   * Get the bounding box of the shape
   * @returns {{x: number, y: number, width: number, height: number}}
   */
  getBounds() {
    return {
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
    };
  }

  /**
   * Check if a point is inside this shape
   * @param {number} x - X coordinate
   * @param {number} y - Y coordinate
   * @returns {boolean}
   */
  containsPoint(x, y) {
    const dx = x - this.x;
    const dy = y - this.y;
    const cos = Math.cos(-this.rotation);
    const sin = Math.sin(-this.rotation);
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;

    if (this.type === 'rect') {
      return rx >= 0 && rx <= this.width && ry >= 0 && ry <= this.height;
    } else if (this.type === 'ellipse') {
      const cx = this.width / 2;
      const cy = this.height / 2;
      return (
        Math.pow((rx - cx) / (this.width / 2), 2) +
          Math.pow((ry - cy) / (this.height / 2), 2) <=
        1
      );
    } else if (this.type === 'line') {
      const x1 = 0,
        y1 = 0;
      const x2 = this.width,
        y2 = this.height;
      const d =
        Math.abs((y2 - y1) * x - (x2 - x1) * y + x2 * y1 - y2 * x1) /
        Math.sqrt(Math.pow(y2 - y1, 2) + Math.pow(x2 - x1, 2));
      return d < 0.5;
    }
    return false;
  }
}

/**
 * Represents an inserted image in a slide.
 * Stores the dataURL source and natural dimensions.
 * Width and height are stored as display dimensions;
 * rotation of 90° or 270° swaps them for aspect-ratio-preserving display.
 */
export class Image {
  constructor(options = {}) {
    this.id = options.id || `image-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.x = options.x !== undefined ? options.x : 0;
    this.y = options.y !== undefined ? options.y : 0;
    this._width = options.width !== undefined ? options.width : 0;
    this._height = options.height !== undefined ? options.height : 0;
    this.rotation = options.rotation !== undefined ? options.rotation : 0;
    this.src = options.src || ''; // dataURL
    this.naturalWidth = options.naturalWidth || 0;
    this.naturalHeight = options.naturalHeight || 0;
  }

  /** Get effective width considering rotation and natural dimensions. */
  get width() {
    if (this.rotation % 180 === 90) {
      return this._height || this.naturalHeight;
    }
    return this._width || this.naturalWidth;
  }

  /** Get effective height considering rotation and natural dimensions. */
  get height() {
    if (this.rotation % 180 === 90) {
      return this._width || this.naturalWidth;
    }
    return this._height || this.naturalHeight;
  }

  /** Set width, preserving display logic. */
  set width(w) {
    this._width = w;
  }

  /** Set height, preserving display logic. */
  set height(h) {
    this._height = h;
  }

  toJSON() {
    return {
      id: this.id,
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      rotation: this.rotation,
      src: this.src,
      naturalWidth: this.naturalWidth,
      naturalHeight: this.naturalHeight
    };
  }

  static fromJSON(data) {
    const img = new Image({
      id: data.id,
      x: data.x,
      y: data.y,
      width: data.width,
      height: data.height,
      rotation: data.rotation,
      src: data.src,
      naturalWidth: data.naturalWidth,
      naturalHeight: data.naturalHeight
    });
    return img;
  }
}

/**
 * TextBox represents a text box element on a slide.
 * Stores paragraphs of text with formatting, position, and rotation.
 */
export class TextBox {
  constructor(options = {}) {
    this.id = options.id || `textbox-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.x = options.x !== undefined ? options.x : 0;
    this.y = options.y !== undefined ? options.y : 0;
    this.width = options.width !== undefined ? options.width : 100;
    this.height = options.height !== undefined ? options.height : 50;
    this.rotation = options.rotation !== undefined ? options.rotation : 0;
    this.paragraphs = options.paragraphs !== undefined ? options.paragraphs : [new Paragraph([new Run('')])];
  }

  toJSON() {
    return {
      id: this.id,
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      rotation: this.rotation,
      paragraphs: this.paragraphs.map((p) => p.toJSON()),
    };
  }

  static fromJSON(data) {
    const paragraphs = (data.paragraphs || []).map((p) => Paragraph.fromJSON(p));
    return new TextBox({
      id: data.id,
      x: data.x,
      y: data.y,
      width: data.width,
      height: data.height,
      rotation: data.rotation,
      paragraphs,
    });
  }
}

/**
 * Group represents a collection of shapes, text boxes, images, or nested groups
 * that can be manipulated as a single unit.
 */
export class Group {
  constructor(options = {}) {
    this.id = options.id || `group-${Date.now()}`;
    this.type = 'group';
    this.children = options.children || [];
    this.x = options.x || 0;
    this.y = options.y || 0;
    this.width = options.width || 100;
    this.height = options.height || 50;
    this.rotation = options.rotation || 0;
  }

  /**
   * Get the bounding box of the group that encompasses all children.
   * @returns {{x: number, y: number, width: number, height: number}}
   */
  bounds() {
    if (!this.children || this.children.length === 0) {
      return { x: this.x, y: this.y, width: this.width, height: this.height };
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    this.children.forEach(child => {
      const childBounds = child.getBounds ? child.getBounds() : {
        x: child.x,
        y: child.y,
        width: child.width,
        height: child.height
      };
      minX = Math.min(minX, childBounds.x);
      minY = Math.min(minY, childBounds.y);
      maxX = Math.max(maxX, childBounds.x + childBounds.width);
      maxY = Math.max(maxY, childBounds.y + childBounds.height);
    });

    return {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY
    };
  }

  /**
   * Flatten the group to get all non-group children.
   * @returns {Array} Array of Shape, TextBox, Image objects (no nested Groups)
   */
  flatten() {
    const result = [];
    this.children.forEach(child => {
      if (child instanceof Group) {
        result.push(...child.flatten());
      } else {
        result.push(child);
      }
    });
    return result;
  }

  toJSON() {
    return {
      id: this.id,
      type: 'group',
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      rotation: this.rotation,
      children: this.children.map(c => c.toJSON ? c.toJSON() : c),
    };
  }

  static fromJSON(data) {
    const children = (data.children || []).map(c => {
      if (c.type === 'group') {
        return Group.fromJSON(c);
      } else if (c.type === 'textbox') {
        return TextBox.fromJSON(c);
      } else if (c.type === 'image') {
        return Image.fromJSON(c);
      } else {
        return Shape.fromJSON(c);
      }
    });
    return new Group({
      id: data.id,
      children,
      x: data.x,
      y: data.y,
      width: data.width,
      height: data.height,
      rotation: data.rotation,
    });
  }
}

/**
 * Placeholder represents a content area within a slide layout.
 */
export class Placeholder {
  constructor(id, type, x = 0, y = 0, width = 0, height = 0) {
    this.id = id;
    this.type = type;
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
    this.content = null;
  }

  toJSON() {
    return {
      id: this.id,
      type: this.type,
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      content: this.content,
    };
  }

  static fromJSON(data) {
    const p = new Placeholder(
      data.id,
      data.type,
      data.x,
      data.y,
      data.width,
      data.height,
    );
    p.content = data.content;
    return p;
  }
}

/**
 * Layout defines the structure of a slide type.
 */
export class Layout {
  constructor(id, name, placeholders) {
    this.id = id;
    this.name = name;
    this.placeholders = placeholders;
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      placeholders: this.placeholders.map((p) => p.toJSON()),
    };
  }

  static fromJSON(data) {
    return new Layout(
      data.id,
      data.name,
      data.placeholders.map((p) => Placeholder.fromJSON(p)),
    );
  }
}

// Predefined layouts
export const LAYOUTS = {
  [LayoutType.title]: new Layout('title', 'Title', [
    new Placeholder('title-1', PlaceholderType.title, 0, 0, 100, 20),
  ]),
  [LayoutType.titleContent]: new Layout('titleContent', 'Title + Content', [
    new Placeholder('title-1', PlaceholderType.title, 0, 0, 100, 15),
    new Placeholder('content-1', PlaceholderType.content, 0, 20, 100, 60),
  ]),
  [LayoutType.twoColumn]: new Layout('twoColumn', 'Two Columns', [
    new Placeholder('title-1', PlaceholderType.title, 0, 0, 100, 10),
    new Placeholder('content-1', PlaceholderType.content, 0, 12, 45, 70),
    new Placeholder('content-2', PlaceholderType.content, 55, 12, 45, 70),
  ]),
  [LayoutType.section]: new Layout('section', 'Section', [
    new Placeholder('title-1', PlaceholderType.title, 0, 0, 100, 15),
    new Placeholder('content-1', PlaceholderType.content, 0, 18, 100, 60),
  ]),
  [LayoutType.blank]: new Layout('blank', 'Blank', []),
};

/**
 * Slide represents a single slide in a presentation.
 */
export class Slide {
  constructor(options = {}) {
    this.id = options.id || `slide-${Date.now()}`;
    this.layout = options.layout || LayoutType.blank;
    this.background = options.background || null;
    this.notes = options.notes || '';
    this.transition = options.transition || null;
    this.transitions = options.transitions || [];
    this.animations = options.animations || [];
    this.shapes = options.shapes || [];
    // Initialize placeholders from the layout
    const layoutDef = LAYOUTS[this.layout];
    if (layoutDef) {
      this.placeholders = layoutDef.placeholders.map((p) => {
        const ph = new Placeholder(p.id, p.type, p.x, p.y, p.width, p.height);
        ph.content = p.content;
        return ph;
      });
    } else {
      this.placeholders = [];
    }
  }

  /**
   * Get placeholder by type
   */
  getPlaceholderByType(type) {
    return this.placeholders.find((p) => p.type === type);
  }

  /**
   * Get all placeholders of a specific type
   */
  getPlaceholdersByType(type) {
    return this.placeholders.filter((p) => p.type === type);
  }

  /**
   * Change the slide layout, preserving content where placeholder types match
   */
  changeLayout(newLayoutType) {
    const oldPlaceholders = new Map();
    this.placeholders.forEach((p) => {
      if (p.content) {
        oldPlaceholders.set(p.type, p.content);
      }
    });

    this.layout = newLayoutType;
    const layoutDef = LAYOUTS[newLayoutType];

    if (layoutDef) {
      this.placeholders = layoutDef.placeholders.map((p) => {
        const ph = new Placeholder(p.id, p.type, p.x, p.y, p.width, p.height);
        // Preserve content where placeholder types match
        if (oldPlaceholders.has(p.type)) {
          ph.content = oldPlaceholders.get(p.type);
        }
        return ph;
      });
    } else {
      this.placeholders = [];
    }
  }

  toJSON() {
    return {
      id: this.id,
      layout: this.layout,
      placeholders: this.placeholders.map((p) => p.toJSON()),
      background: this.background,
      notes: this.notes,
      transition: this.transition,
      transitions: this.transitions,
      animations: this.animations,
      shapes: this.shapes.map((s) => s.toJSON()),
    };
  }

  static fromJSON(data) {
    const slide = new Slide({
      id: data.id,
      layout: data.layout,
      background: data.background,
      notes: data.notes,
      transition: data.transition,
      transitions: data.transitions,
      animations: data.animations,
      shapes: data.shapes ? data.shapes.map((s) => Shape.fromJSON(s)) : [],
    });

    slide.placeholders = data.placeholders.map((p) => Placeholder.fromJSON(p));
    return slide;
  }
}
