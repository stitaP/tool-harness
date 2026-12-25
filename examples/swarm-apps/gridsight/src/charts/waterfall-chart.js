/**
 * WaterfallChart class for rendering waterfall charts with sequential positive/negative
 * contributions, running totals, and connector lines between bars.
 */

import { LinearScale } from './scales.js';

export class WaterfallChart {
  /**
   * @param {Object} options
   * @param {Object} options.colors - Color scheme
   * @param {string} options.colors.positive - Color for positive bars
   * @param {string} options.colors.negative - Color for negative bars
   * @param {string} options.colors.total - Color for total bars
   * @param {string} options.colors.connector - Color for connector lines
   * @param {number} [options.barWidth=40] - Width of each bar
   * @param {number} [options.gap=8] - Gap between bars
   */
  constructor({ colors, barWidth = 40, gap = 8 }) {
    if (!colors || typeof colors !== 'object') {
      throw new TypeError('colors must be an object');
    }
    if (!colors.positive || typeof colors.positive !== 'string') {
      throw new TypeError('colors.positive must be a string');
    }
    if (!colors.negative || typeof colors.negative !== 'string') {
      throw new TypeError('colors.negative must be a string');
    }
    if (!colors.total || typeof colors.total !== 'string') {
      throw new TypeError('colors.total must be a string');
    }
    if (!colors.connector || typeof colors.connector !== 'string') {
      throw new TypeError('colors.connector must be a string');
    }
    if (typeof barWidth !== 'number' || barWidth <= 0) {
      throw new TypeError('barWidth must be a positive number');
    }
    if (typeof gap !== 'number' || gap < 0) {
      throw new TypeError('gap must be a non-negative number');
    }

    this.colors = colors;
    this.barWidth = barWidth;
    this.gap = gap;
  }

  /**
   * Compute running totals for waterfall data.
   * @param {Array<{label: string, value: number, type: 'positive'|'negative'|'total'}>} data
   * @returns {Array<number>} Running totals for each item
   */
  computeRunningTotals(data) {
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Data must be a non-empty array');
    }

    const runningTotals = [];
    let currentTotal = 0;

    for (let i = 0; i < data.length; i++) {
      const item = data[i];
      
      if (!item || typeof item.value !== 'number') {
        throw new Error(`Item ${i} must have a numeric value`);
      }

      if (item.type === 'total') {
        currentTotal = item.value;
      } else {
        currentTotal += item.value;
      }
      
      runningTotals.push(currentTotal);
    }

    return runningTotals;
  }

  /**
   * Compute layout for waterfall chart bars and connectors.
   * @param {Array<{label: string, value: number, type: 'positive'|'negative'|'total'}>} data
   * @param {Object} chartBounds - Chart bounds {x, y, width, height}
   * @param {Object} options - Optional xScale and yScale (LinearScale instances)
   * @returns {Object} Layout with bars, connectors, and yScale
   */
  computeLayout(data, chartBounds, options = {}) {
    // Input validation
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Data must be a non-empty array');
    }

    if (!chartBounds || typeof chartBounds.width !== 'number' || typeof chartBounds.height !== 'number') {
      throw new Error('chartBounds must have width and height properties');
    }

    // Validate first item is not negative without prior total
    if (data[0].type === 'negative') {
      throw new Error('First item cannot be negative without prior total');
    }

    // Compute running totals
    const runningTotals = this.computeRunningTotals(data);

    // Determine y domain (need to include 0 and all running totals)
    const allYValues = [0, ...runningTotals];
    const yMin = Math.min(...allYValues);
    const yMax = Math.max(...allYValues);

    // Create scales if not provided
    const xScale = options.xScale || new LinearScale(
      [0, data.length],
      [chartBounds.x, chartBounds.x + chartBounds.width]
    );
    const yScale = options.yScale || new LinearScale(
      [yMin, yMax],
      [chartBounds.y + chartBounds.height, chartBounds.y]
    );

    // Compute bars
    const bars = [];
    const connectors = [];

    for (let i = 0; i < data.length; i++) {
      const item = data[i];
      const runningTotal = runningTotals[i];
      const prevRunningTotal = i === 0 ? 0 : runningTotals[i - 1];

      // Bar x position (band scale)
      const x = chartBounds.x + i * (this.barWidth + this.gap) + this.gap / 2;

      // Bar y position and height (DATA values)
      let baseline, top, height, y;
      
      if (item.type === 'total') {
        // Total bars go from 0 to value
        baseline = 0;
        top = runningTotal;
        height = Math.abs(top - baseline);
        y = yScale.map(top);
      } else {
        // Regular bars: baseline = previous running total, top = current running total
        baseline = prevRunningTotal;
        top = runningTotal;
        height = Math.abs(top - baseline);
        y = top >= baseline ? yScale.map(top) : yScale.map(baseline);
      }

      // Determine color based on type
      let color;
      if (item.type === 'total') {
        color = this.colors.total;
      } else if (item.value >= 0) {
        color = this.colors.positive;
      } else {
        color = this.colors.negative;
      }

      bars.push({
        x,
        y,
        width: this.barWidth,
        height,
        baseline,
        top,
        label: item.label,
        type: item.type,
        value: item.value,
        runningTotal,
        color
      });

      // Compute connector (from previous bar top to current bar baseline)
      // Connector goes from previous bar's top to current bar's baseline
      if (i > 0) {
        const prevBar = bars[i - 1];
        const prevBarTop = prevBar.top;
        const currBarBaseline = baseline;
        
        connectors.push({
          x1: prevBar.x + prevBar.width + this.gap / 2,
          y1: prevBarTop,
          x2: x + this.gap / 2,
          y2: currBarBaseline,
          color: this.colors.connector
        });
      }
    }

    return { bars, connectors, yScale };
  }

  /**
   * Render waterfall chart to canvas context.
   * @param {CanvasRenderingContext2D} ctx - Canvas 2D context
   * @param {Object} layout - Layout returned by computeLayout()
   */
  render(ctx, layout) {
    if (!ctx || typeof ctx.fillRect !== 'function') {
      throw new TypeError('ctx must be a CanvasRenderingContext2D');
    }
    if (!layout || !Array.isArray(layout.bars)) {
      throw new Error('layout must be an object with bars array from computeLayout()');
    }

    const yScale = layout.yScale;

    // Draw connectors first (so they appear under bars)
    if (layout.connectors) {
      for (const connector of layout.connectors) {
        ctx.strokeStyle = connector.color;
        ctx.beginPath();
        ctx.moveTo(connector.x1, yScale.map(connector.y1));
        ctx.lineTo(connector.x2, yScale.map(connector.y2));
        ctx.stroke();
      }
    }

    // Draw bars
    for (const bar of layout.bars) {
      ctx.fillStyle = bar.color;
      ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
    }
  }
}