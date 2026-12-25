/**
 * Stylesheet for XLSX export (US00215).
 * Manages number formats, fonts, borders, fills, and cell style XFs.
 */

const XML_ENTITIES = {
  amp: '&amp;',
  lt: '&lt;',
  gt: '&gt;',
  quot: '&quot;',
  apos: '&apos;',
};

function escapeXml(value) {
  return String(value)
    .replace(/&/g, XML_ENTITIES.amp)
    .replace(/</g, XML_ENTITIES.lt)
    .replace(/>/g, XML_ENTITIES.gt)
    .replace(/"/g, XML_ENTITIES.quot)
    .replace(/'/g, XML_ENTITIES.apos);
}

// Built-in number format IDs (Excel standard)
const BUILTIN_FORMATS = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  5: '$#,##0_);($#,##0)',
  6: '$#,##0_);[Red]($#,##0)',
  7: '$#,##0.00_);($#,##0.00)',
  8: '$#,##0.00_);[Red]($#,##0.00)',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'mm-dd-yy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'm/d/yy h:mm',
  37: '#,##0_);(#,##0)',
  38: '#,##0_);[Red](#,##0)',
  39: '#,##0.00_);(#,##0.00)',
  40: '#,##0.00_);[Red](#,##0.00)',
  41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@)',
  42: '_($* #,##0_);_($* (#,##0);_($* "-"_);_(@)',
  43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@)',
  44: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mmss.0',
  48: '##0.0E+0',
  49: '@',
};

/**
 * Stylesheet manages all style components for XLSX export.
 * Handles number formats, fonts, borders, fills, and cell XFs.
 */
export class Stylesheet {
  constructor() {
    // Number formats: Map<formatId, formatCode>
    this.numberFormats = new Map();
    // Custom format codes to assigned format IDs (starting from 164)
    this.customFormatIds = new Map();
    this.nextCustomFormatId = 164;

    // Fonts: array of font objects
    this.fonts = [
      { name: 'Calibri', size: 11, color: 'FF000000', bold: false, italic: false, underline: false },
    ];

    // Fills: array of fill objects
    this.fills = [
      { type: 'none' },           // 0: no fill
      { type: 'gray125' },        // 1: gray125 pattern
    ];

    // Borders: array of border objects
    this.borders = [
      { left: {}, right: {}, top: {}, bottom: {}, diagonal: {} }, // 0: no border
    ];

    // Cell XFs (style formats): array of xf objects
    this.cellXfs = [
      { numFmtId: 0, fontId: 0, fillId: 0, borderId: 0, applyNumberFormat: false }, // 0: default
    ];

    // Cell styles (named styles)
    this.cellStyles = [
      { name: 'Normal', xfId: 0, builtinId: 0 },
    ];

    // Differential formats (for conditional formatting)
    this.dxfs = [];
  }

  /**
   * Get or create a number format ID for a format code.
   * Always creates custom format IDs (>= 164) so they are written to the XML
   * and can be read back by the importer.
   * @param {string} formatCode - The number format code (e.g., '$#,##0.00', '0.00%')
   * @returns {number} The format ID
   */
  getNumberFormatId(formatCode) {
    if (!formatCode) return 0;

    // Check custom formats first
    const existing = this.customFormatIds.get(formatCode);
    if (existing !== undefined) {
      return existing;
    }

    // Create new custom format (always use custom IDs so they're written to XML)
    const id = this.nextCustomFormatId++;
    this.numberFormats.set(id, formatCode);
    this.customFormatIds.set(formatCode, id);
    return id;
  }

  /**
   * Get or create a font ID.
   * @param {Object} font - Font properties
   * @returns {number} Font ID
   */
  getFontId(font) {
    const key = JSON.stringify(font);
    for (let i = 0; i < this.fonts.length; i++) {
      if (JSON.stringify(this.fonts[i]) === key) {
        return i;
      }
    }
    this.fonts.push(font);
    return this.fonts.length - 1;
  }

  /**
   * Get or create a fill ID.
   * @param {Object} fill - Fill properties
   * @returns {number} Fill ID
   */
  getFillId(fill) {
    const key = JSON.stringify(fill);
    for (let i = 0; i < this.fills.length; i++) {
      if (JSON.stringify(this.fills[i]) === key) {
        return i;
      }
    }
    this.fills.push(fill);
    return this.fills.length - 1;
  }

  /**
   * Get or create a border ID.
   * @param {Object} border - Border properties
   * @returns {number} Border ID
   */
  getBorderId(border) {
    const key = JSON.stringify(border);
    for (let i = 0; i < this.borders.length; i++) {
      if (JSON.stringify(this.borders[i]) === key) {
        return i;
      }
    }
    this.borders.push(border);
    return this.borders.length - 1;
  }

  /**
   * Get or create a cell XF (style format) ID.
   * @param {Object} xf - XF properties
   * @returns {number} XF ID
   */
  getCellXfId(xf) {
    const key = JSON.stringify(xf);
    for (let i = 0; i < this.cellXfs.length; i++) {
      if (JSON.stringify(this.cellXfs[i]) === key) {
        return i;
      }
    }
    this.cellXfs.push(xf);
    return this.cellXfs.length - 1;
  }

  /**
   * Get a cell style XF ID for a cell with format.
   * @param {Object} cellFormat - Cell format from grid model
   * @returns {number} XF ID
   */
  getStyleIdForCell(cellFormat) {
    if (!cellFormat) return 0;

    const numFmtId = cellFormat.numberFormat
      ? this.getNumberFormatId(cellFormat.numberFormat)
      : 0;

    const fontId = this.getFontId({
      name: cellFormat.fontName || 'Calibri',
      size: cellFormat.fontSize || 11,
      color: cellFormat.fontColor || 'FF000000',
      bold: cellFormat.bold || false,
      italic: cellFormat.italic || false,
      underline: cellFormat.underline || false,
    });

    const fillId = cellFormat.backgroundColor
      ? this.getFillId({ type: 'solid', color: cellFormat.backgroundColor })
      : 0;

    const borderId = (cellFormat.borderTop || cellFormat.borderBottom ||
                      cellFormat.borderLeft || cellFormat.borderRight)
      ? this.getBorderId({
          left: cellFormat.borderLeft ? { style: cellFormat.borderLeft.style || 'thin', color: cellFormat.borderLeft.color || 'FF000000' } : {},
          right: cellFormat.borderRight ? { style: cellFormat.borderRight.style || 'thin', color: cellFormat.borderRight.color || 'FF000000' } : {},
          top: cellFormat.borderTop ? { style: cellFormat.borderTop.style || 'thin', color: cellFormat.borderTop.color || 'FF000000' } : {},
          bottom: cellFormat.borderBottom ? { style: cellFormat.borderBottom.style || 'thin', color: cellFormat.borderBottom.color || 'FF000000' } : {},
          diagonal: {},
        })
      : 0;

    return this.getCellXfId({
      numFmtId,
      fontId,
      fillId,
      borderId,
      applyNumberFormat: numFmtId !== 0,
      applyFont: fontId !== 0,
      applyFill: fillId !== 0,
      applyBorder: borderId !== 0,
    });
  }

  /**
   * Generate the XML for styles.xml.
   * @returns {string} XML content for styles.xml
   */
  toXml() {
    // Number formats
    const numFmtsXml = this.numberFormats.size > 0
      ? `<numFmts count="${this.numberFormats.size}">${[...this.numberFormats.entries()]
          .map(([id, code]) => `<numFmt numFmtId="${id}" formatCode="${escapeXml(code)}"/>`)
          .join('')}</numFmts>`
      : '<numFmts count="0"/>';

    // Fonts
    const fontsXml = `<fonts count="${this.fonts.length}">${this.fonts.map(font => {
      const color = font.color ? `<color rgb="${font.color}"/>` : '';
      const bold = font.bold ? '<b/>' : '';
      const italic = font.italic ? '<i/>' : '';
      const underline = font.underline ? '<u val="single"/>' : '';
      return `<font><sz val="${font.size}"/><color rgb="${font.color || 'FF000000'}"/><name val="${escapeXml(font.name)}"/><family val="2"/><scheme val="minor"/>${bold}${italic}${underline}</font>`;
    }).join('')}</fonts>`;

    // Fills
    const fillsXml = `<fills count="${this.fills.length}">${this.fills.map(fill => {
      if (fill.type === 'none') {
        return '<fill><patternFill patternType="none"/></fill>';
      }
      if (fill.type === 'gray125') {
        return '<fill><patternFill patternType="gray125"/></fill>';
      }
      if (fill.type === 'solid') {
        return `<fill><patternFill patternType="solid"><fgColor rgb="${fill.color}"/><bgColor rgb="${fill.color}"/></patternFill></fill>`;
      }
      return '<fill><patternFill patternType="none"/></fill>';
    }).join('')}</fills>`;

    // Borders
    const bordersXml = `<borders count="${this.borders.length}">${this.borders.map(border => {
      const writeBorder = (side, name) => {
        const b = border[name];
        if (!b || !b.style) return `<${name}/>`;
        return `<${name} style="${b.style}"><color rgb="${b.color || 'FF000000'}"/></${name}>`;
      };
      return `<border>${writeBorder(border.left, 'left')}${writeBorder(border.right, 'right')}${writeBorder(border.top, 'top')}${writeBorder(border.bottom, 'bottom')}${writeBorder(border.diagonal, 'diagonal')}</border>`;
    }).join('')}</borders>`;

    // Cell XFs
    const cellXfsXml = `<cellXfs count="${this.cellXfs.length}">${this.cellXfs.map(xf => {
      const attrs = [];
      attrs.push(`numFmtId="${xf.numFmtId}"`);
      attrs.push(`fontId="${xf.fontId}"`);
      attrs.push(`fillId="${xf.fillId}"`);
      attrs.push(`borderId="${xf.borderId}"`);
      if (xf.applyNumberFormat) attrs.push('applyNumberFormat="1"');
      if (xf.applyFont) attrs.push('applyFont="1"');
      if (xf.applyFill) attrs.push('applyFill="1"');
      if (xf.applyBorder) attrs.push('applyBorder="1"');
      return `<xf ${attrs.join(' ')}/>`;
    }).join('')}</cellXfs>`;

    // Cell styles
    const cellStylesXml = `<cellStyles count="${this.cellStyles.length}">${this.cellStyles.map(style =>
      `<cellStyle name="${escapeXml(style.name)}" xfId="${style.xfId}" builtinId="${style.builtinId}"/>`
    ).join('')}</cellStyles>`;

    // DXFs (differential formats)
    const dxfsXml = this.dxfs.length > 0
      ? `<dxfs count="${this.dxfs.length}">${this.dxfs.map(dxf => `<dxf>${dxf}</dxf>`).join('')}</dxfs>`
      : '<dxfs count="0"/>';

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
${numFmtsXml}
${fontsXml}
${fillsXml}
${bordersXml}
${cellXfsXml}
${cellStylesXml}
${dxfsXml}
</styleSheet>`;
  }
}

/**
 * Create a default stylesheet with common formats.
 * @returns {Stylesheet} Configured stylesheet
 */
export function createDefaultStylesheet() {
  const stylesheet = new Stylesheet();

  // Add common custom formats
  stylesheet.getNumberFormatId('$#,##0.00');     // Currency
  stylesheet.getNumberFormatId('0.00%');         // Percentage
  stylesheet.getNumberFormatId('yyyy-mm-dd');    // Date
  stylesheet.getNumberFormatId('h:mm:ss');       // Time
  stylesheet.getNumberFormatId('0.00');          // Number with 2 decimals
  stylesheet.getNumberFormatId('#,##0');         // Number with thousands separator

  return stylesheet;
}

export default Stylesheet;