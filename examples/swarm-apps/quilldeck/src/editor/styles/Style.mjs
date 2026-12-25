// NO_REUSE: the ready tool module:gridsight/src/io/xlsx-styles.mjs is an XLSX cell
// stylesheet (number formats, fills, borders, cellXfs, styles.xml). It models spreadsheet
// cells, not WordprocessingML paragraph styles, so its code cannot be adapted here.
/** Supported style types. */
export const STYLE_TYPES = ['paragraph'];

/** Supported paragraph alignments. */
export const ALIGNMENTS = ['left', 'center', 'right', 'justify'];

/** Defaults applied when a property is not supplied. */
export const DEFAULT_STYLE_PROPERTIES = {
  type: 'paragraph',
  fontFamily: 'Calibri',
  fontSize: 11,
  color: '#000000',
  alignment: 'left',
  lineSpacing: 1.15,
};

/**
 * A paragraph style definition.
 *
 * Mirrors a WordprocessingML <w:style> paragraph style: identity (name, type,
 * basedOn, nextStyle) plus paragraph formatting (fontFamily, fontSize, color,
 * alignment, lineSpacing) and run formatting (bold, italic, underline, background)
 * carried in `runProperties`.
 */
export class Style {
  /**
   * @param {object} props
   * @param {string} props.name - Style name (required, non-empty).
   * @param {string} [props.type='paragraph'] - Style type; only 'paragraph' is supported.
   * @param {string|null} [props.basedOn=null] - Name of the parent style.
   * @param {string|null} [props.nextStyle=null] - Name of the style used after this one.
   * @param {string} [props.fontFamily] - Font family name.
   * @param {number} [props.fontSize] - Font size in points.
   * @param {string} [props.color] - Text colour as a hex string, e.g. '#2E3A59'.
   * @param {string} [props.alignment] - One of ALIGNMENTS.
   * @param {number} [props.lineSpacing] - Line spacing multiplier (e.g. 1.15).
   * @param {object} [props.runProperties] - Run formatting: bold, italic, underline, background.
   */
  constructor(props = {}) {
    if (!props || typeof props !== 'object') {
      throw new TypeError('Style requires a properties object');
    }
    const { name } = props;
    if (typeof name !== 'string' || name.trim() === '') {
      throw new TypeError('Style name must be a non-empty string');
    }

    const type = props.type ?? DEFAULT_STYLE_PROPERTIES.type;
    if (!STYLE_TYPES.includes(type)) {
      throw new TypeError(
        `Unsupported style type "${type}"; expected one of ${STYLE_TYPES.join(', ')}`,
      );
    }

    const fontSize = props.fontSize ?? DEFAULT_STYLE_PROPERTIES.fontSize;
    if (
      typeof fontSize !== 'number' ||
      !Number.isFinite(fontSize) ||
      fontSize <= 0
    ) {
      throw new TypeError('Style fontSize must be a positive number of points');
    }

    const color = props.color ?? DEFAULT_STYLE_PROPERTIES.color;
    if (typeof color !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(color)) {
      throw new TypeError('Style color must be a hex string such as "#2E3A59"');
    }

    const alignment = props.alignment ?? DEFAULT_STYLE_PROPERTIES.alignment;
    if (!ALIGNMENTS.includes(alignment)) {
      throw new TypeError(
        `Unsupported alignment "${alignment}"; expected one of ${ALIGNMENTS.join(', ')}`,
      );
    }

    const lineSpacing =
      props.lineSpacing ?? DEFAULT_STYLE_PROPERTIES.lineSpacing;
    if (
      typeof lineSpacing !== 'number' ||
      !Number.isFinite(lineSpacing) ||
      lineSpacing <= 0
    ) {
      throw new TypeError('Style lineSpacing must be a positive number');
    }

    const basedOn = props.basedOn ?? null;
    if (
      basedOn !== null &&
      (typeof basedOn !== 'string' || basedOn.trim() === '')
    ) {
      throw new TypeError('Style basedOn must be a non-empty string or null');
    }
    const nextStyle = props.nextStyle ?? null;
    if (
      nextStyle !== null &&
      (typeof nextStyle !== 'string' || nextStyle.trim() === '')
    ) {
      throw new TypeError('Style nextStyle must be a non-empty string or null');
    }

    const runProperties = { ...(props.runProperties ?? {}) };
    for (const key of ['bold', 'italic', 'underline']) {
      if (key in runProperties && typeof runProperties[key] !== 'boolean') {
        throw new TypeError(`Style runProperties.${key} must be a boolean`);
      }
    }
    if (
      'background' in runProperties &&
      typeof runProperties.background !== 'string'
    ) {
      throw new TypeError('Style runProperties.background must be a string');
    }

    this.name = name.trim();
    this.type = type;
    this.basedOn = basedOn;
    this.nextStyle = nextStyle;
    this.fontFamily = props.fontFamily ?? DEFAULT_STYLE_PROPERTIES.fontFamily;
    this.fontSize = fontSize;
    this.color = color;
    this.alignment = alignment;
    this.lineSpacing = lineSpacing;
    this.runProperties = runProperties;

    // Track which properties were explicitly supplied so inheritance can tell
    // "not set" apart from "set to the default value".
    this.explicitProperties = new Set();
    for (const key of [
      'fontFamily',
      'fontSize',
      'color',
      'alignment',
      'lineSpacing',
    ]) {
      if (props[key] !== undefined) this.explicitProperties.add(key);
    }
    if (props.runProperties !== undefined)
      this.explicitProperties.add('runProperties');
  }

  /** @returns {boolean} Whether the style renders bold. */
  get bold() {
    return this.runProperties.bold === true;
  }

  /** @returns {boolean} Whether the style renders italic. */
  get italic() {
    return this.runProperties.italic === true;
  }

  /** @returns {boolean} Whether the style underlines text. */
  get underline() {
    return this.runProperties.underline === true;
  }

  /** @returns {string|null} Background colour, if any. */
  get background() {
    return this.runProperties.background ?? null;
  }

  /**
   * The formatting properties explicitly set on this style (used for inheritance).
   * Properties that were never supplied are omitted so a parent can supply them.
   * @returns {object} Plain object of own properties.
   */
  ownProperties() {
    const own = {};
    for (const key of [
      'fontFamily',
      'fontSize',
      'color',
      'alignment',
      'lineSpacing',
    ]) {
      if (this.explicitProperties.has(key)) own[key] = this[key];
    }
    if (this.explicitProperties.has('runProperties')) {
      own.runProperties = { ...this.runProperties };
    }
    return own;
  }

  /** @returns {object} Plain object representation. */
  toJSON() {
    return {
      name: this.name,
      type: this.type,
      basedOn: this.basedOn,
      nextStyle: this.nextStyle,
      fontFamily: this.fontFamily,
      fontSize: this.fontSize,
      color: this.color,
      alignment: this.alignment,
      lineSpacing: this.lineSpacing,
      runProperties: { ...this.runProperties },
    };
  }
}

export default Style;
