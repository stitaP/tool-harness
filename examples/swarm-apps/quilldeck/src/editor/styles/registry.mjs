// NO_REUSE: the ready tool module:gridsight/src/io/xlsx-styles.mjs is an XLSX cell
// stylesheet (number formats, fills, borders, cellXfs, styles.xml). It models spreadsheet
// cells, not WordprocessingML paragraph styles, so its code cannot be adapted here.
import { Style } from './Style.mjs';

/**
 * Built-in paragraph styles.
 *
 * Values marked TODO_OWNER are Word-like defaults used until the owner confirms
 * the exact font family, size, colour, alignment and line spacing for each style.
 * The card fixes only Heading 1 (28pt, bold, #2E3A59) and Code (monospace, 10pt,
 * background #F5F5F5).
 */
export const BUILTIN_STYLES = [
  {
    name: 'Normal',
    type: 'paragraph',
    basedOn: null,
    nextStyle: 'Normal',
    fontFamily: 'Calibri', // TODO_OWNER: default font family
    fontSize: 11, // TODO_OWNER: default font size
    color: '#000000', // TODO_OWNER: default text colour
    alignment: 'left', // TODO_OWNER: default alignment
    lineSpacing: 1.15, // TODO_OWNER: default line spacing
    runProperties: {},
  },
  {
    name: 'Heading 1',
    type: 'paragraph',
    basedOn: 'Normal',
    nextStyle: 'Normal',
    fontFamily: 'Calibri', // TODO_OWNER: default font family
    fontSize: 28,
    color: '#2E3A59',
    alignment: 'left', // TODO_OWNER: default alignment
    lineSpacing: 1.15, // TODO_OWNER: default line spacing
    runProperties: { bold: true },
  },
  {
    name: 'Heading 2',
    type: 'paragraph',
    basedOn: 'Normal',
    nextStyle: 'Normal',
    fontFamily: 'Calibri', // TODO_OWNER: default font family
    fontSize: 20, // TODO_OWNER: default font size
    color: '#2E3A59', // TODO_OWNER: default text colour
    alignment: 'left', // TODO_OWNER: default alignment
    lineSpacing: 1.15, // TODO_OWNER: default line spacing
    runProperties: { bold: true },
  },
  {
    name: 'Heading 3',
    type: 'paragraph',
    basedOn: 'Normal',
    nextStyle: 'Normal',
    fontFamily: 'Calibri', // TODO_OWNER: default font family
    fontSize: 16, // TODO_OWNER: default font size
    color: '#2E3A59', // TODO_OWNER: default text colour
    alignment: 'left', // TODO_OWNER: default alignment
    lineSpacing: 1.15, // TODO_OWNER: default line spacing
    runProperties: { bold: true },
  },
  {
    name: 'Title',
    type: 'paragraph',
    basedOn: 'Normal',
    nextStyle: 'Normal',
    fontFamily: 'Calibri', // TODO_OWNER: default font family
    fontSize: 32, // TODO_OWNER: default font size
    color: '#1F2937', // TODO_OWNER: default text colour
    alignment: 'center', // TODO_OWNER: default alignment
    lineSpacing: 1.15, // TODO_OWNER: default line spacing
    runProperties: { bold: true },
  },
  {
    name: 'Quote',
    type: 'paragraph',
    basedOn: 'Normal',
    nextStyle: 'Normal',
    fontFamily: 'Calibri', // TODO_OWNER: default font family
    fontSize: 12, // TODO_OWNER: default font size
    color: '#4B5563', // TODO_OWNER: default text colour
    alignment: 'left', // TODO_OWNER: default alignment
    lineSpacing: 1.5, // TODO_OWNER: default line spacing
    runProperties: { italic: true },
  },
  {
    name: 'Code',
    type: 'paragraph',
    basedOn: 'Normal',
    nextStyle: 'Normal',
    fontFamily: 'monospace',
    fontSize: 10,
    color: '#1F2937', // TODO_OWNER: default text colour
    alignment: 'left', // TODO_OWNER: default alignment
    lineSpacing: 1.0, // TODO_OWNER: default line spacing
    runProperties: { background: '#F5F5F5' },
  },
];

/**
 * Registry of paragraph styles with lookup, registration and inheritance resolution.
 */
export class StyleRegistry {
  constructor(styles = []) {
    /** @type {Map<string, Style>} */
    this.styles = new Map();
    for (const style of styles) {
      this.register(style);
    }
  }

  /**
   * Register a style (a Style instance or a plain properties object).
   * @param {Style|object} style
   * @returns {Style} The registered style.
   */
  register(style) {
    const instance = style instanceof Style ? style : new Style(style);
    this.styles.set(instance.name, instance);
    return instance;
  }

  /**
   * Look up a style by name.
   * @param {string} name
   * @returns {Style} The style.
   * @throws {Error} If the name is invalid or unknown.
   */
  get(name) {
    if (typeof name !== 'string' || name.trim() === '') {
      throw new TypeError('Style name must be a non-empty string');
    }
    const style = this.styles.get(name);
    if (!style) {
      throw new Error(`Unknown style "${name}"`);
    }
    return style;
  }

  /**
   * All registered styles, in registration order.
   * @returns {Style[]}
   */
  list() {
    return [...this.styles.values()];
  }

  /**
   * Resolve a style's inheritance chain: parent properties merged with the child's
   * own properties, child wins. runProperties are merged key by key.
   * @param {Style|string} style - A style instance or a style name.
   * @returns {Style} A new Style with the fully resolved properties.
   */
  resolveInheritance(style) {
    const child = typeof style === 'string' ? this.get(style) : style;
    if (!(child instanceof Style)) {
      throw new TypeError('resolveInheritance expects a Style or a style name');
    }

    const chain = [];
    const seen = new Set();
    let current = child;
    while (current) {
      if (seen.has(current.name)) {
        throw new Error(
          `Circular style inheritance detected at "${current.name}"`,
        );
      }
      seen.add(current.name);
      chain.push(current);
      current = current.basedOn ? this.styles.get(current.basedOn) : null;
    }

    const resolved = {};
    const runProperties = {};
    // Walk from the root ancestor down to the child so the child overrides.
    for (const link of [...chain].reverse()) {
      Object.assign(resolved, link.ownProperties());
      Object.assign(runProperties, link.runProperties);
    }
    resolved.runProperties = runProperties;

    return new Style({
      name: child.name,
      type: child.type,
      basedOn: child.basedOn,
      nextStyle: child.nextStyle,
      ...resolved,
    });
  }
}

/** The default registry, pre-populated with the seven built-in styles. */
export const registry = new StyleRegistry(BUILTIN_STYLES);

/**
 * Look up a style in the default registry.
 * @param {string} name
 * @returns {Style}
 */
export function get(name) {
  return registry.get(name);
}

/**
 * Register a style in the default registry.
 * @param {Style|object} style
 * @returns {Style}
 */
export function register(style) {
  return registry.register(style);
}

/**
 * List the styles in the default registry.
 * @returns {Style[]}
 */
export function list() {
  return registry.list();
}

/**
 * Resolve inheritance for a style in the default registry.
 * @param {Style|string} style
 * @returns {Style}
 */
export function resolveInheritance(style) {
  return registry.resolveInheritance(style);
}

export { Style };
export default registry;
