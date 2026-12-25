// GridSight 3D Chart Legend Renderer (US0053)
// Renders legend with colored squares and series names

import { DEFAULT_PALETTE, LABEL_FONT } from '../../charts/chart2d.js';

/**
 * @typedef {Object} LegendEntry
 * @property {string} name - Series name
 * @property {string} color - Series color (hex)
 */

/**
 * @typedef {Object} LegendConfig
 * @property {string} [layout='horizontal'] - 'horizontal' or 'vertical'
 * @property {string} [position='bottom'] - 'bottom' or 'right' (for horizontal/vertical layouts)
 * @property {string} [labelFont] - Font for legend labels
 * @property {number} [itemSize=12] - Size of color square
 * @property {number} [itemSpacing=8] - Spacing between items
 * @property {number} [padding=8] - Padding around legend
 */

/**
 * LegendRenderer draws a legend with colored squares and series names
 * Supports horizontal bottom or vertical right layouts with overlap detection
 */
export class LegendRenderer {
  /**
   * @param {LegendConfig} [config={}] - Configuration options
   */
  constructor(config = {}) {
    this.config = {
      // TODO_OWNER: confirm preferred default; both supported layouts are available.
      layout: 'horizontal',
      position: config.position || (config.layout === 'vertical' ? 'right' : 'bottom'),
      labelFont: LABEL_FONT,
      itemSize: 12,
      itemSpacing: 8,
      padding: 8,
      ...config
    };
    this.entries = [];
    this.lastItems = [];
  }

  _measure(ctx) {
    const measure = ctx?.measureText?.bind(ctx);
    this._textWidths = this.entries.map(entry => Math.ceil(measure ? measure(entry.name).width : entry.name.length * 7));
  }

  _itemWidths() {
    return this.entries.map((entry, index) => this.config.itemSize + 4 + (this._textWidths?.[index] ?? entry.name.length * 7));
  }

  getItemBounds(width, height) {
    const bounds = this.calculateBounds(width, height);
    const { itemSize, itemSpacing, padding } = this.config;
    const widths = this._itemWidths();
    return this.entries.map((entry, index) => ({
      ...entry,
      x: this.config.layout === 'horizontal'
        ? bounds.x + padding + widths.slice(0, index).reduce((sum, value) => sum + value + itemSpacing, 0)
        : bounds.x + padding,
      y: this.config.layout === 'horizontal'
        ? bounds.y + padding
        : bounds.y + padding + index * (itemSize + itemSpacing),
      width: widths[index], height: itemSize,
    }));
  }

  static rectanglesOverlap(a, b) {
    return a.x < b.x + b.width && a.x + a.width > b.x &&
      a.y < b.y + b.height && a.y + a.height > b.y;
  }

  hasItemOverlap(width, height) {
    const items = this.getItemBounds(width, height);
    return items.some((item, index) => items.slice(index + 1).some(other => LegendRenderer.rectanglesOverlap(item, other)));
  }

  /**
   * Set the legend entries from series data
   * @param {Array<{name?: string, color?: string}>} series - Array of series
   * @returns {LegendEntry[]} The configured entries
   */
  setEntries(series) {
    this.entries = series.map((item, index) => ({
      name: item.name || `Series ${index + 1}`,
      color: item.color || DEFAULT_PALETTE[index % DEFAULT_PALETTE.length]
    }));
    return this.entries;
  }

  /**
   * Calculate legend bounds based on layout
   * @param {number} width - Available width
   * @param {number} height - Available height
   * @returns {{x: number, y: number, width: number, height: number}} Bounding box
   */
  calculateBounds(width, height) {
    if (!this.entries.length) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }

    const itemSize = this.config.itemSize;
    const itemSpacing = this.config.itemSpacing;
    const padding = this.config.padding;

    const widths = this._itemWidths();
    const contentWidth = widths.reduce((sum, value) => sum + value, 0);
    const legendWidth = this.config.layout === 'horizontal'
      ? contentWidth + Math.max(0, this.entries.length - 1) * itemSpacing + padding * 2
      : Math.max(...widths) + padding * 2;
    const legendHeight = this.config.layout === 'horizontal'
      ? itemSize + padding * 2
      : this.entries.length * itemSize + Math.max(0, this.entries.length - 1) * itemSpacing + padding * 2;

    // Position based on layout and position config
    let x, y;
    if (this.config.layout === 'horizontal' && this.config.position === 'bottom') {
      x = (width - legendWidth) / 2;
      y = height - legendHeight - padding;
    } else if (this.config.layout === 'horizontal' && this.config.position === 'top') {
      x = (width - legendWidth) / 2;
      y = padding;
    } else if (this.config.layout === 'vertical' && this.config.position === 'right') {
      x = width - legendWidth - padding;
      y = (height - legendHeight) / 2;
    } else {
      // Default: vertical left
      x = padding;
      y = (height - legendHeight) / 2;
    }

    return { x, y, width: legendWidth, height: legendHeight };
  }

  /**
   * Check if legend would overlap with a given rectangle
   * @param {{x: number, y: number, width: number, height: number}} rect - Rectangle to check
   * @returns {boolean} True if there would be overlap
   */
  wouldOverlap(rect) {
    const bounds = this.calculateBounds(rect.width, rect.height);
    
    // Simple overlap detection: check if legend bounds intersect with rect
    return !(bounds.x + bounds.width < rect.x ||
             bounds.x > rect.x + rect.width ||
             bounds.y + bounds.height < rect.y ||
             bounds.y > rect.y + rect.height);
  }

  /**
   * Switch layout and detect if there would be overlap
   * @param {number} width - Available width
   * @param {number} height - Available height
   * @returns {{layout: string, hasOverlap: boolean}} New layout and overlap status
   */
  switchLayout(width, height) {
    const currentLayout = this.config.layout;
    const newLayout = currentLayout === 'horizontal' ? 'vertical' : 'horizontal';
    
    // Temporarily switch to test for overlap
    const originalLayout = this.config.layout;
    this.config.layout = newLayout;
    
    const bounds = this.calculateBounds(width, height);
    const hasOverlap = this._detectOverlap(bounds, width, height);
    
    // Keep the selected layout and its automatic position.
    this.config.position = newLayout === 'vertical' ? 'right' : 'bottom';
    const items = this.getItemBounds(width, height);
    const allItemsVisible = items.every(item => item.x >= 0 && item.y >= 0 && item.x + item.width <= width && item.y + item.height <= height);
    return { layout: newLayout, hasOverlap, allItemsVisible, items };
  }

  /**
   * Detect if legend overlaps with chart area
   * @param {{x: number, y: number, width: number, height: number}} bounds - Legend bounds
   * @param {number} width - Canvas width
   * @param {number} height - Canvas height
   * @returns {boolean} True if there's overlap
   * @private
   */
  _detectOverlap(bounds, width, height) {
    // Consider chart area as having margins
    const margin = 60;
    const chartArea = {
      x: margin,
      y: margin,
      width: width - margin * 2,
      height: height - margin * 2
    };
    
    return !(bounds.x + bounds.width < chartArea.x ||
             bounds.x > chartArea.x + chartArea.width ||
             bounds.y + bounds.height < chartArea.y ||
             bounds.y > chartArea.y + chartArea.height);
  }

  /**
   * Render the legend
   * @param {CanvasRenderingContext2D} ctx - 2D canvas context
   * @param {number} width - Canvas width
   * @param {number} height - Canvas height
   */
  render(ctx, width, height) {
    if (!this.entries.length) return;

    ctx.save();
    ctx.font = this.config.labelFont;
    this._measure(ctx);
    const bounds = this.calculateBounds(width, height);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const itemSize = this.config.itemSize;
    const itemSpacing = this.config.itemSpacing;
    const padding = this.config.padding;

    this.entries.forEach((entry, index) => {
      const item = this.getItemBounds(width, height)[index];
      const itemX = item.x;
      const itemY = item.y;

      // Draw color square
      ctx.fillStyle = entry.color;
      ctx.fillRect(itemX, itemY, itemSize, itemSize);

      // Draw label
      ctx.fillStyle = '#475569';
      ctx.fillText(entry.name, itemX + itemSize + 4, itemY + itemSize / 2);
    });

    ctx.restore();
    this.lastItems = this.getItemBounds(width, height);
    return this.lastItems;
  }

  /**
   * Get the current legend entries
   * @returns {LegendEntry[]}
   */
  getEntries() {
    return [...this.entries];
  }

  /**
   * Get the current layout
   * @returns {string}
   */
  getLayout() {
    return this.config.layout;
  }
}

export default LegendRenderer;