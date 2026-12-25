/**
 * ColumnChart class for rendering grouped vertical bar charts with pixel-perfect positioning.
 * Uses Scale instances for x (band) and y (linear) axes.
 */

export class ColumnChart {
  /**
   * @param {Object} options
   * @param {Scale} options.xScale - Band scale for categories (maps category index to pixel position)
   * @param {Scale} options.yScale - Linear scale for values (maps data value to pixel position)
   * @param {number} [options.groupPadding=0.2] - Padding between category groups as ratio of band width
   * @param {number} [options.seriesPadding=0.1] - Padding between bars within a group as ratio of bar width
   */
  constructor({ xScale, yScale, groupPadding = 0.2, seriesPadding = 0.1 }) {
    if (!xScale || typeof xScale.map !== 'function') {
      throw new TypeError('xScale must be a Scale instance with a map() method');
    }
    if (!yScale || typeof yScale.map !== 'function') {
      throw new TypeError('yScale must be a Scale instance with a map() method');
    }
    if (groupPadding < 0 || groupPadding >= 1) {
      throw new RangeError('groupPadding must be in range [0, 1)');
    }
    if (seriesPadding < 0 || seriesPadding >= 1) {
      throw new RangeError('seriesPadding must be in range [0, 1)');
    }

    this.xScale = xScale;
    this.yScale = yScale;
    this.groupPadding = groupPadding;
    this.seriesPadding = seriesPadding;
  }

  /**
   * Compute layout for column chart bars.
   * @param {Array<{key: string, values: number[], color: string}>} data - Series data
   * @param {Object} chartBounds - Chart bounds {x, y, width, height}
   * @returns {Object} Layout with bars, xAxisBounds, yAxisBounds
   */
  computeLayout(data, chartBounds) {
    // Input validation
    if (!data || !Array.isArray(data) || data.length === 0) {
      throw new Error('Data must be a non-empty array of series');
    }

    const seriesCount = data.length;
    const categoryCount = data[0]?.values?.length ?? 0;

    if (categoryCount === 0) {
      throw new Error('Series must have at least one value');
    }

    // Validate all series have same length
    for (let i = 0; i < seriesCount; i++) {
      if (!data[i] || !Array.isArray(data[i].values)) {
        throw new Error(`Series ${i} must have a values array`);
      }
      if (data[i].values.length !== categoryCount) {
        throw new Error(`Series ${i} must have ${categoryCount} values (same as first series)`);
      }
    }

    // Validate chartBounds
    if (!chartBounds || typeof chartBounds.width !== 'number' || typeof chartBounds.height !== 'number') {
      throw new Error('chartBounds must have width and height properties');
    }

    // Calculate band width from xScale
    // xScale maps category index to pixel position (center of band)
    // Band width = distance between adjacent category centers
    const bandWidth = this.xScale.map(1) - this.xScale.map(0);

    // Calculate bar width
    // barWidth = bandWidth * (1 - groupPadding) / seriesCount - seriesPadding
    const availableWidth = bandWidth * (1 - this.groupPadding);
    const barWidth = availableWidth / seriesCount - this.seriesPadding;

    if (barWidth <= 0) {
      throw new Error('Bar width must be positive; reduce groupPadding or seriesPadding');
    }

    // Baseline at y=0
    const baseline = this.yScale.map(0);

    // Compute bar rectangles
    const bars = [];

    for (let seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++) {
      const series = data[seriesIndex];
      const color = series.color || '#2563eb';

      for (let categoryIndex = 0; categoryIndex < categoryCount; categoryIndex++) {
        const value = series.values[categoryIndex];

        // Bar x position
        // x = xScale.map(categoryIndex) + groupPadding * bandWidth + seriesIndex * (barWidth + seriesPadding)
        const x = this.xScale.map(categoryIndex) + this.groupPadding * bandWidth + seriesIndex * (barWidth + this.seriesPadding);

        // Bar y position and height
        // baseline = yScale.map(0)
        // height = |yScale.map(value) - baseline|
        // y = value >= 0 ? yScale.map(value) : baseline
        const valuePosition = this.yScale.map(value);
        const height = Math.abs(valuePosition - baseline);
        const y = value >= 0 ? valuePosition : baseline;

        bars.push({
          x,
          y,
          width: barWidth,
          height,
          seriesIndex,
          categoryIndex,
          value,
          color
        });
      }
    }

    // Axis bounds
    const xAxisBounds = {
      x: chartBounds.x,
      y: chartBounds.y + chartBounds.height,
      width: chartBounds.width,
      height: 1
    };

    const yAxisBounds = {
      x: chartBounds.x,
      y: chartBounds.y,
      width: 1,
      height: chartBounds.height
    };

    return {
      bars,
      xAxisBounds,
      yAxisBounds,
      baseline,
      bandWidth,
      barWidth
    };
  }

  /**
   * Render column chart bars to canvas context.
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

    for (const bar of layout.bars) {
      ctx.fillStyle = bar.color;
      ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
    }
  }
}