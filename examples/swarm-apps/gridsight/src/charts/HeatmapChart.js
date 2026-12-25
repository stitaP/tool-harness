/**
 * HeatmapChart class for GridSight chart renderer.
 * Renders rectangular cells with color interpolation, categorical axes,
 * color legend, and cell hit-testing with value tooltip.
 */

import { LinearScale } from './scales.js';

const TAU = Math.PI * 2;

/**
 * Interpolate a color from a palette at a given ratio (0-1).
 * Uses nearest-neighbor interpolation to return exact palette colors.
 * @param {string[]} palette - Array of hex color strings
 * @param {number} ratio - Position in palette (0-1)
 * @returns {string} Hex color from palette
 */
function interpolateColor(palette, ratio) {
  if (!Array.isArray(palette) || palette.length === 0) {
    return '#cccccc';
  }
  if (palette.length === 1) {
    return palette[0] || '#cccccc';
  }
  
  // Clamp ratio to [0, 1]
  ratio = Math.max(0, Math.min(1, ratio));
  
  // Use nearest-neighbor: round to nearest palette index
  const maxIndex = palette.length - 1;
  const index = Math.round(ratio * maxIndex);
  
  return palette[index] || palette[0];
}

/**
 * Default color palette for heatmaps.
 * Sequential blue-white-red diverging palette centered at zero.
 */
const DEFAULT_PALETTE = [
  '#3182ce', '#63b6d2', '#a7d3f0', '#edf2f7', 
  '#ffffff', '#fee8c0', '#fdbb84', '#fc8d59', '#e34a33', '#b30000',
];

/**
 * HeatmapChart renders 2D categorical data as colored cells.
 */
export class HeatmapChart {
  /**
   * @param {Object} options
   * @param {string[]} options.xCategories - X-axis category labels
   * @param {string[]} options.yCategories - Y-axis category labels
   * @param {number[][]} options.data - 2D array of values (y rows, x columns)
   * @param {number} [options.min] - Minimum value for color scale (auto if not provided)
   * @param {number} [options.max] - Maximum value for color scale (auto if not provided)
   * @param {string[]} [options.palette] - Color palette array (default: diverging blue-white-red)
   * @param {boolean} [options.diverging] - Whether to use diverging scale centered at zero
   * @param {number} [options.cellPadding=2] - Padding between cells in pixels
   * @param {string} [options.xlabel=''] - X-axis label
   * @param {string} [options.ylabel=''] - Y-axis label
   * @param {string} [options.title=''] - Chart title
   */
  constructor({
    xCategories,
    yCategories,
    data,
    min = null,
    max = null,
    palette = DEFAULT_PALETTE,
    diverging = true,
    cellPadding = 2,
    xlabel = '',
    ylabel = '',
    title = '',
  }) {
    if (!Array.isArray(xCategories)) {
      throw new TypeError('xCategories must be an array');
    }
    if (!Array.isArray(yCategories)) {
      throw new TypeError('yCategories must be an array');
    }
    if (!Array.isArray(data)) {
      throw new TypeError('data must be a 2D array');
    }
    
    this.xCategories = xCategories.map(String);
    this.yCategories = yCategories.map(String);
    this.data = data;
    this.palette = palette;
    this.diverging = diverging;
    this.cellPadding = cellPadding;
    this.xlabel = xlabel;
    this.ylabel = ylabel;
    this.title = title;
    
    // Compute domain from data
    const { min: computedMin, max: computedMax } = this._computeDomain();
    this._min = min !== null ? min : computedMin;
    this._max = max !== null ? max : computedMax;
    
    // Create color scale
    this._colorScale = this._createColorScale();
  }
  
  /**
   * Compute the min/max domain from the data.
   * @returns {{min: number, max: number}}
   */
  _computeDomain() {
    let min = Infinity;
    let max = -Infinity;
    
    for (const row of this.data) {
      if (!Array.isArray(row)) continue;
      for (const value of row) {
        if (typeof value !== 'number' || !Number.isFinite(value)) continue;
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
    }
    
    // Handle empty data
    if (min === Infinity) min = 0;
    if (max === -Infinity) max = 0;
    
    // For diverging scale, ensure zero is included if negative values exist
    if (this.diverging && min < 0) {
      max = Math.max(max, -min);
    }
    
    return { min, max };
  }
  
  /**
   * Create a color scale function.
   * @returns {function(number): string}
   */
  _createColorScale() {
    const { min, max } = this.domain;
    const range = max - min;
    
    if (range === 0) {
      // All values are the same
      return () => this.palette[Math.floor(this.palette.length / 2)];
    }
    
    return (value) => {
      const ratio = (value - min) / range;
      return interpolateColor(this.palette, ratio);
    };
  }
  
  /**
   * Get the color scale domain.
   * @returns {{min: number, max: number}}
   */
  get domain() {
    return { min: this._min, max: this._max };
  }
  
  /**
   * Get color for a value.
   * @param {number} value
   * @returns {string}
   */
  getColor(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return 'transparent';
    }
    return this._colorScale(value);
  }
  
  /**
   * Compute layout for the heatmap.
   * @param {Object} bounds - Plot bounds {left, top, right, bottom}
   * @returns {Object} Layout with cells, axes, legend
   */
  computeLayout(bounds = { left: 56, top: 44, right: 356, bottom: 344 }) {
    const { xCategories, yCategories, data, cellPadding, diverging, _min: min, _max: max } = this;
    
    const width = bounds.right - bounds.left;
    const height = bounds.bottom - bounds.top;
    
    const xCount = xCategories.length;
    const yCount = yCategories.length;
    
    // Cell dimensions with padding
    const totalPaddingX = (xCount - 1) * cellPadding;
    const totalPaddingY = (yCount - 1) * cellPadding;
    const cellWidth = xCount > 0 ? (width - totalPaddingX) / xCount : 0;
    const cellHeight = yCount > 0 ? (height - totalPaddingY) / yCount : 0;
    
    const cells = [];
    
    for (let row = 0; row < yCount; row++) {
      for (let col = 0; col < xCount; col++) {
        const x = bounds.left + col * (cellWidth + cellPadding);
        const y = bounds.top + row * (cellHeight + cellPadding);
        
        let value = null;
        if (row < data.length && col < data[row].length) {
          value = data[row][col];
        }
        
        const color = (typeof value === 'number' && Number.isFinite(value))
          ? this._colorScale(value)
          : 'transparent';
        
        cells.push({
          x,
          y,
          width: cellWidth,
          height: cellHeight,
          col,
          row,
          value,
          color,
        });
      }
    }
    
    // Compute legend dimensions
    const legendWidth = 12;
    const legendHeight = height - 40;
    
    // Compute legend ticks (inverted: top = max, bottom = min)
    const numTicks = 5;
    const ticks = [];
    for (let i = 0; i <= numTicks; i++) {
      const value = max - (max - min) * (i / numTicks);
      const y = (legendHeight - 20) * (i / numTicks) + 10;
      ticks.push({ value, y });
    }
    
    const legend = {
      x: bounds.right + 10,
      y: bounds.top + 20,
      width: legendWidth,
      height: legendHeight,
      min,
      max,
      ticks,
    };
    
    return {
      width,
      height,
      bounds,
      cells,
      xCategories,
      yCategories,
      legend,
      min,
      max,
      xlabel: this.xlabel,
      ylabel: this.ylabel,
      title: this.title,
    };
  }
  
  /**
   * Get cell at a point.
   * @param {number} x - X coordinate
   * @param {number} y - Y coordinate
   * @param {Object} layout - Layout from computeLayout
   * @returns {Object|null} Cell info or null
   */
  getCellAtPoint(x, y, layout) {
    const { bounds, cells } = layout;
    
    for (const cell of cells) {
      if (x >= cell.x && x < cell.x + cell.width &&
          y >= cell.y && y < cell.y + cell.height) {
        return {
          col: cell.col,
          row: cell.row,
          value: cell.value,
          color: cell.color,
        };
      }
    }
    
    return null;
  }
  
  /**
   * Render the heatmap.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object} layout
   */
  render(ctx, layout) {
    if (!ctx || typeof ctx.save !== 'function') {
      throw new Error('A valid CanvasRenderingContext2D is required');
    }
    
    ctx.save();
    
    const { cells, xCategories, yCategories, bounds, cellPadding, title } = layout;
    const xCount = xCategories.length;
    const yCount = yCategories.length;
    
    // Use cell dimensions from layout (already calculated correctly)
    const cellWidth = xCount > 0 ? layout.width / xCount : 0;
    const cellHeight = yCount > 0 ? layout.height / yCount : 0;
    
    // Draw cells
    for (const cell of cells) {
      ctx.fillStyle = cell.color;
      ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
    }
    
    // Draw title
    if (title) {
      ctx.fillStyle = '#1e293b';
      ctx.font = '18px sans-serif';
      ctx.textAlign = 'center';
      if (ctx.fillText) {
        ctx.fillText(title, layout.width / 2, 18);
      }
    }
    
    // Draw category labels
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    
    // Y-axis category labels
    for (let row = 0; row < yCount; row++) {
      const y = bounds.top + row * cellHeight + cellHeight / 2;
      if (ctx.fillText) {
        ctx.fillText(yCategories[row], bounds.left - 8, y);
      }
    }
    
    // X-axis category labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let col = 0; col < xCount; col++) {
      const x = bounds.left + col * cellWidth + cellWidth / 2;
      if (ctx.fillText) {
        ctx.fillText(xCategories[col], x, bounds.bottom + 10);
      }
    }
    
    // Draw legend
    this._drawLegend(ctx, layout);
    
    ctx.restore();
  }
  
  /**
   * Draw the color legend.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object} layout
   */
  _drawLegend(ctx, layout) {
    const { legend, min, max } = layout;
    
    // Draw legend background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(legend.x - 4, legend.y - 10, legend.width + 8, legend.height + 20);
    
    // Draw legend border (if strokeRect is available)
    if (ctx.strokeRect) {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.strokeRect(legend.x - 4, legend.y - 10, legend.width + 8, legend.height + 20);
    }
    
    // Draw gradient
    const gradient = ctx.createLinearGradient(legend.x, legend.y, legend.x, legend.y + legend.height);
    
    // Add color stops from palette
    for (let i = 0; i < this.palette.length; i++) {
      const ratio = i / (this.palette.length - 1);
      gradient.addColorStop(ratio, this.palette[i]);
    }
    
    ctx.fillStyle = gradient;
    ctx.fillRect(legend.x, legend.y, legend.width, legend.height);
    
    // Draw tick marks and labels
    ctx.fillStyle = '#64748b';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    
    const numTicks = 5;
    for (let i = 0; i <= numTicks; i++) {
      const value = max - (max - min) * (i / numTicks);
      const y = legend.y + (legend.height - 20) * (i / numTicks) + 10;
      if (ctx.fillText) {
        ctx.fillText(value.toFixed(0), legend.x + legend.width + 8, y);
      }
    }
  }
}