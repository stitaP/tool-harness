/**
 * HistogramChart class for GridSight chart renderer.
 * Renders histograms with automatic bin selection (Sturges, Scott, Freedman-Diaconis),
 * exact bar edge alignment, and frequency/density modes.
 */

// Path2D polyfill for environments without a canvas implementation (e.g. Node.js tests).
let Path2D = globalThis.Path2D;
if (typeof Path2D !== 'function') {
  Path2D = class Path2D {
    constructor() {
      this.commands = [];
    }
    moveTo(x, y) {
      this.commands.push({ type: 'moveTo', x, y });
    }
    lineTo(x, y) {
      this.commands.push({ type: 'lineTo', x, y });
    }
    rect(x, y, w, h) {
      this.commands.push({ type: 'rect', x, y, w, h });
    }
    closePath() {
      this.commands.push({ type: 'closePath' });
    }
  };
}

import { LinearScale } from './scales.js';

/**
 * Bin count algorithms
 */
export const BinAlgorithm = {
  STURGES: 'sturges',
  SCOTT: 'scott',
  FREEDMAN_DIACONIS: 'freedman-diaconis',
};

/**
 * Compute bin count using Sturges' formula: k = ceil(log2(n) + 1)
 * @param {number[]} data - Input data array
 * @returns {number} Number of bins
 */
export function sturgesBinCount(data) {
  const n = data.length;
  if (n <= 1) return 1;
  return Math.ceil(Math.log2(n) + 1);
}

/**
 * Compute bin count using Scott's normal reference rule: k = ceil((max - min) / (3.5 * sigma * n^(-1/3)))
 * @param {number[]} data - Input data array
 * @returns {number} Number of bins
 */
export function scottBinCount(data) {
  const n = data.length;
  if (n <= 1) return 1;
  
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min;
  
  if (range === 0) return 1;
  
  // Compute standard deviation
  const mean = data.reduce((sum, v) => sum + v, 0) / n;
  const variance = data.reduce((sum, v) => sum + (v - mean) ** 2, 0) / n;
  const sigma = Math.sqrt(variance);
  
  if (sigma === 0) return 1;
  
  const binWidth = 3.5 * sigma * Math.pow(n, -1/3);
  return Math.ceil(range / binWidth);
}

/**
 * Compute bin count using Freedman-Diaconis rule: k = ceil((max - min) / (2 * IQR * n^(-1/3)))
 * @param {number[]} data - Input data array
 * @returns {number} Number of bins
 */
export function freedmanDiaconisBinCount(data) {
  const n = data.length;
  if (n <= 1) return 1;
  
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min;
  
  if (range === 0) return 1;
  
  // Compute IQR
  const sorted = [...data].sort((a, b) => a - b);
  const q1Index = Math.floor(n * 0.25);
  const q3Index = Math.floor(n * 0.75);
  const q1 = sorted[q1Index];
  const q3 = sorted[q3Index];
  const iqr = q3 - q1;
  
  if (iqr === 0) return 1;
  
  const binWidth = 2 * iqr * Math.pow(n, -1/3);
  return Math.ceil(range / binWidth);
}

/**
 * Compute optimal bin count using the specified algorithm
 * @param {number[]} data - Input data array
 * @param {string} algorithm - Bin algorithm to use
 * @returns {number} Number of bins
 */
export function computeBinCount(data, algorithm = BinAlgorithm.STURGES) {
  switch (algorithm) {
    case BinAlgorithm.STURGES:
      return sturgesBinCount(data);
    case BinAlgorithm.SCOTT:
      return scottBinCount(data);
    case BinAlgorithm.FREEDMAN_DIACONIS:
      return freedmanDiaconisBinCount(data);
    default:
      return sturgesBinCount(data);
  }
}

/**
 * Compute histogram bins with exact edges
 * @param {number[]} data - Input data array
 * @param {number} binCount - Number of bins
 * @returns {Object} { bins: Array<{start, end, count, density}>, binWidth, min, max, binCount }
 */
export function computeBins(data, binCount) {
  if (data.length === 0 || binCount <= 0) {
    return { bins: [], binWidth: 0, min: 0, max: 0, binCount: 0 };
  }
  
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min;
  
  if (range === 0) {
    // All values are the same - single bin
    return {
      bins: [{ start: min, end: max, count: data.length, density: 1 }],
      binWidth: 0,
      min,
      max,
      binCount: 1,
    };
  }
  
  const binWidth = range / binCount;
  const bins = [];
  
  for (let i = 0; i < binCount; i++) {
    const start = min + i * binWidth;
    const end = min + (i + 1) * binWidth;
    bins.push({ start, end, count: 0, density: 0 });
  }
  
  // Count values in each bin
  for (const value of data) {
    if (value === max) {
      // Max value goes in the last bin
      bins[binCount - 1].count++;
    } else {
      const index = Math.floor((value - min) / binWidth);
      if (index >= 0 && index < binCount) {
        bins[index].count++;
      }
    }
  }
  
  // Compute density (area = 1)
  const totalCount = data.length;
  for (const bin of bins) {
    bin.density = bin.count / (totalCount * binWidth);
  }
  
  return { bins, binWidth, min, max, binCount };
}

export class HistogramChart {
  /**
   * @param {Object} options
   * @param {LinearScale} options.xScale - X axis scale (maps data values to pixels)
   * @param {LinearScale} options.yScale - Y axis scale (maps frequency/density to pixels)
   * @param {string} [options.mode='frequency'] - 'frequency' or 'density'
   * @param {string} [options.binAlgorithm='sturges'] - Bin selection algorithm
   * @param {number} [options.binCount] - Manual bin count (overrides algorithm)
   * @param {string} [options.barColor='#2563eb'] - Bar fill color
   * @param {string} [options.edgeColor='#1e40af'] - Bar edge color
   * @param {number} [options.edgeWidth=1] - Bar edge width in pixels
   * @param {number} [options.opacity=0.8] - Bar fill opacity (0-1)
   */
  constructor({
    xScale,
    yScale,
    mode = 'frequency',
    binAlgorithm = BinAlgorithm.STURGES,
    binCount,
    barColor = '#2563eb',
    edgeColor = '#1e40af',
    edgeWidth = 1,
    opacity = 0.8,
  }) {
    if (!xScale || typeof xScale.map !== 'function') {
      throw new TypeError('xScale must be a Scale instance with a map() method');
    }
    if (!yScale || typeof yScale.map !== 'function') {
      throw new TypeError('yScale must be a Scale instance with a map() method');
    }
    if (mode !== 'frequency' && mode !== 'density') {
      throw new TypeError('mode must be "frequency" or "density"');
    }
    if (typeof opacity !== 'number' || opacity < 0 || opacity > 1) {
      throw new TypeError('opacity must be a number between 0 and 1');
    }
    if (typeof edgeWidth !== 'number' || edgeWidth < 0) {
      throw new TypeError('edgeWidth must be a non-negative number');
    }

    this.xScale = xScale;
    this.yScale = yScale;
    this.mode = mode;
    this.binAlgorithm = binAlgorithm;
    this.binCount = binCount;
    this.barColor = barColor;
    this.edgeColor = edgeColor;
    this.edgeWidth = edgeWidth;
    this.opacity = opacity;
  }

  /**
   * Compute histogram layout from raw data
   * @param {number[]} data - Array of numeric values
   * @param {Object} bounds - Plot bounds {left, top, right, bottom}
   * @returns {Object} Layout with bars, bins, and metadata
   */
  computeLayout(data, bounds) {
    if (!Array.isArray(data)) {
      throw new TypeError('data must be an array');
    }
    
    // Filter out non-finite values
    const validData = data.filter(v => typeof v === 'number' && Number.isFinite(v));
    
    if (validData.length === 0) {
      return {
        bars: [],
        bins: [],
        binCount: 0,
        binWidth: 0,
        min: 0,
        max: 0,
        totalCount: 0,
        mode: this.mode,
      };
    }
    
    // Determine bin count
    const binCount = this.binCount || computeBinCount(validData, this.binAlgorithm);
    
    // Compute bins with exact edges
    const { bins, binWidth, min, max, binCount: actualBinCount } = computeBins(validData, binCount);
    
    // Map bins to pixel coordinates
    const bars = bins.map((bin, index) => {
      const x = this.xScale.map(bin.start);
      const xEnd = this.xScale.map(bin.end);
      const width = Math.abs(xEnd - x);
      
      const value = this.mode === 'density' ? bin.density : bin.count;
      const y = this.yScale.map(value);
      const baseline = this.yScale.map(0);
      const height = Math.abs(baseline - y);
      
      return {
        x: Math.min(x, xEnd),
        y: Math.min(y, baseline),
        width,
        height,
        start: bin.start,
        end: bin.end,
        count: bin.count,
        density: bin.density,
        value,
        index,
      };
    });
    
    return {
      bars,
      bins,
      binCount: actualBinCount,
      binWidth,
      min,
      max,
      totalCount: validData.length,
      mode: this.mode,
      baseline: this.yScale.map(0),
    };
  }

  /**
   * Render the histogram onto a canvas context
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object} layout - Layout returned by computeLayout()
   */
  render(ctx, layout) {
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.beginPath !== 'function') {
      throw new TypeError('A valid CanvasRenderingContext2D is required');
    }
    if (!layout || !layout.bars) {
      throw new TypeError('A valid layout object is required');
    }

    ctx.save();
    
    // Set styles
    ctx.fillStyle = this.barColor;
    ctx.globalAlpha = this.opacity;
    ctx.strokeStyle = this.edgeColor;
    ctx.lineWidth = this.edgeWidth;
    
    // Draw each bar
    for (const bar of layout.bars) {
      if (bar.width <= 0 || bar.height <= 0) continue;
      
      ctx.beginPath();
      ctx.rect(bar.x, bar.y, bar.width, bar.height);
      ctx.fill();
      
      if (this.edgeWidth > 0) {
        ctx.stroke();
      }
    }
    
    ctx.restore();
  }

  /**
   * Find the bar nearest to the given pixel coordinates (for hit-testing)
   * @param {number} x - X coordinate in pixels
   * @param {number} y - Y coordinate in pixels
   * @param {Object} layout - Layout returned by computeLayout()
   * @returns {Object|null} Nearest bar layout, or null when there are no bars
   */
  getNearestBar(x, y, layout) {
    if (!layout || !layout.bars || layout.bars.length === 0) {
      return null;
    }

    let nearest = null;
    let minDistSq = Infinity;

    for (const bar of layout.bars) {
      // Check if point is inside bar
      const barCenterX = bar.x + bar.width / 2;
      const barCenterY = bar.y + bar.height / 2;
      const dx = barCenterX - x;
      const dy = barCenterY - y;
      const distSq = dx * dx + dy * dy;
      
      if (distSq < minDistSq) {
        minDistSq = distSq;
        nearest = bar;
      }
    }

    return nearest;
  }

  /**
   * Get the bin algorithm name
   * @returns {string}
   */
  getBinAlgorithm() {
    return this.binAlgorithm;
  }

  /**
   * Set the bin algorithm
   * @param {string} algorithm
   */
  setBinAlgorithm(algorithm) {
    if (!Object.values(BinAlgorithm).includes(algorithm)) {
      throw new TypeError(`Invalid bin algorithm: ${algorithm}`);
    }
    this.binAlgorithm = algorithm;
  }

  /**
   * Get the current mode
   * @returns {string}
   */
  getMode() {
    return this.mode;
  }

  /**
   * Set the mode
   * @param {string} mode - 'frequency' or 'density'
   */
  setMode(mode) {
    if (mode !== 'frequency' && mode !== 'density') {
      throw new TypeError('mode must be "frequency" or "density"');
    }
    this.mode = mode;
  }
}