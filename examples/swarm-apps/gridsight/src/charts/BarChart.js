/**
 * BarChart class for rendering horizontal bar charts with pixel-perfect positioning.
 * Mirrors ColumnChart (vertical bars) with the value axis on x and the category
 * band axis on y, so long category labels read naturally on the left.
 *
 * Uses Scale instances from ./scales.js:
 *  - xScale: value scale (LinearScale/LogScale) mapping data values to pixel x
 *  - yScale: band scale mapping category index to the TOP pixel y of its band
 *    (bandHeight = yScale.map(1) - yScale.map(0), like ColumnChart's bandWidth)
 *
 * Modes: 'grouped' (bars side by side within a band) and 'stacked'
 * (segments end to end; positives stack right from 0, negatives stack left).
 */

const DEFAULT_BAR_PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed'];

export class BarChart {
  /**
   * @param {Object} options
   * @param {Scale} options.xScale - Value scale for the horizontal (value) axis
   * @param {Scale} options.yScale - Band scale for categories (maps category index to band top y)
   * @param {'grouped'|'stacked'} [options.mode='grouped'] - Bar arrangement mode
   * @param {number} [options.groupPadding=0.2] - Padding between category bands as ratio of band height
   * @param {number} [options.seriesPadding=0.1] - Padding between bars within a group as ratio of bar height
   */
  constructor({ xScale, yScale, mode = 'grouped', groupPadding = 0.2, seriesPadding = 0.1 }) {
    if (!xScale || typeof xScale.map !== 'function') {
      throw new TypeError('xScale must be a Scale instance with a map() method');
    }
    if (!yScale || typeof yScale.map !== 'function') {
      throw new TypeError('yScale must be a Scale instance with a map() method');
    }
    if (mode !== 'grouped' && mode !== 'stacked') {
      throw new RangeError(`mode must be 'grouped' or 'stacked', got '${mode}'`);
    }
    if (groupPadding < 0 || groupPadding >= 1) {
      throw new RangeError('groupPadding must be in range [0, 1)');
    }
    if (seriesPadding < 0 || seriesPadding >= 1) {
      throw new RangeError('seriesPadding must be in range [0, 1)');
    }

    this.xScale = xScale;
    this.yScale = yScale;
    this.mode = mode;
    this.groupPadding = groupPadding;
    this.seriesPadding = seriesPadding;
    this.data = null;
    this._layout = null;
  }

  /**
   * Bind data for live updates. The next render() uses the new data.
   * @param {Array<{key: string, values: number[], color?: string}>} data - Series data
   * @returns {BarChart} this, for chaining
   */
  setData(data) {
    this._validateData(data);
    this.data = data;
    this._layout = null;
    return this;
  }

  _validateData(data) {
    if (!data || !Array.isArray(data) || data.length === 0) {
      throw new Error('Data must be a non-empty array of series');
    }
    const categoryCount = data[0]?.values?.length ?? 0;
    if (categoryCount === 0) {
      throw new Error('Series must have at least one value');
    }
    for (let i = 0; i < data.length; i++) {
      if (!data[i] || !Array.isArray(data[i].values)) {
        throw new Error(`Series ${i} must have a values array`);
      }
      if (data[i].values.length !== categoryCount) {
        throw new Error(`Series ${i} must have ${categoryCount} values (same as first series)`);
      }
    }
  }

  /**
   * Compute layout for horizontal bar chart bars.
   * @param {Array<{key: string, values: number[], color?: string}>} data - Series data
   * @param {Object} chartBounds - Chart bounds {x, y, width, height}
   * @returns {Object} Layout with bars, xAxisBounds, yAxisBounds, baseline, bandHeight, barHeight, mode
   */
  computeLayout(data, chartBounds) {
    this._validateData(data);

    if (!chartBounds || typeof chartBounds.width !== 'number' || typeof chartBounds.height !== 'number') {
      throw new Error('chartBounds must have width and height properties');
    }

    const seriesCount = data.length;
    const categoryCount = data[0].values.length;

    // Band height from the category (band) scale: distance between adjacent band tops.
    const bandHeight = this.yScale.map(1) - this.yScale.map(0);

    // Baseline at value 0 on the value axis.
    const baseline = this.xScale.map(0);

    let barHeight;
    if (this.mode === 'grouped') {
      // Same gap math as ColumnChart, with height in place of width:
      // barHeight = bandHeight * (1 - groupPadding) / seriesCount - seriesPadding
      const availableHeight = bandHeight * (1 - this.groupPadding);
      barHeight = availableHeight / seriesCount - this.seriesPadding;
    } else {
      // Stacked: one full bar per category, centered in the band.
      barHeight = bandHeight * (1 - this.groupPadding);
    }

    if (barHeight <= 0) {
      throw new Error('Bar height must be positive; reduce groupPadding or seriesPadding');
    }

    const bars = [];

    for (let categoryIndex = 0; categoryIndex < categoryCount; categoryIndex++) {
      const bandTop = this.yScale.map(categoryIndex);

      let barTop;
      if (this.mode === 'grouped') {
        // y = bandTop + groupPadding * bandHeight + seriesIndex * (barHeight + seriesPadding)
        barTop = (seriesIndex) =>
          bandTop + this.groupPadding * bandHeight + seriesIndex * (barHeight + this.seriesPadding);
      } else {
        barTop = () => bandTop + (bandHeight - barHeight) / 2;
      }

      if (this.mode === 'grouped') {
        for (let seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++) {
          const value = data[seriesIndex].values[categoryIndex];
          const valuePosition = this.xScale.map(value);
          const x = value >= 0 ? baseline : valuePosition;
          const width = Math.abs(valuePosition - baseline);
          bars.push({
            x,
            y: barTop(seriesIndex),
            width,
            height: barHeight,
            seriesIndex,
            categoryIndex,
            value,
            color: data[seriesIndex].color || DEFAULT_BAR_PALETTE[seriesIndex % DEFAULT_BAR_PALETTE.length]
          });
        }
      } else {
        // Stacked: positives accumulate rightward from 0, negatives leftward.
        let posAccum = 0;
        let negAccum = 0;
        for (let seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++) {
          const value = data[seriesIndex].values[categoryIndex];
          let segStart;
          let segEnd;
          if (value >= 0) {
            segStart = posAccum;
            segEnd = posAccum + value;
            posAccum = segEnd;
          } else {
            segEnd = negAccum;
            segStart = negAccum + value;
            negAccum = segStart;
          }
          const x = this.xScale.map(segStart);
          const width = Math.abs(this.xScale.map(segEnd) - this.xScale.map(segStart));
          bars.push({
            x,
            y: barTop(),
            width,
            height: barHeight,
            seriesIndex,
            categoryIndex,
            value,
            color: data[seriesIndex].color || DEFAULT_BAR_PALETTE[seriesIndex % DEFAULT_BAR_PALETTE.length]
          });
        }
      }
    }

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

    const layout = {
      bars,
      xAxisBounds,
      yAxisBounds,
      baseline,
      bandHeight,
      barHeight,
      mode: this.mode
    };
    this._layout = layout;
    return layout;
  }

  /**
   * Render horizontal bars to a Canvas 2D context with fillRect.
   * @param {CanvasRenderingContext2D} ctx - Canvas 2D context
   * @param {Object} [layoutOrBounds] - Layout from computeLayout(), or chartBounds
   *   to lay out the bound data (from setData) first — the live-update path.
   */
  render(ctx, layoutOrBounds) {
    if (!ctx || typeof ctx.fillRect !== 'function') {
      throw new TypeError('ctx must be a CanvasRenderingContext2D');
    }
    let layout = layoutOrBounds;
    if (!layout || !Array.isArray(layout.bars)) {
      if (!this.data) {
        throw new Error('No layout and no bound data: call setData() or pass a layout from computeLayout()');
      }
      layout = this.computeLayout(this.data, layoutOrBounds || { x: 0, y: 0, width: 300, height: 150 });
    }
    for (const bar of layout.bars) {
      ctx.fillStyle = bar.color;
      ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
    }
    return layout;
  }

  /**
   * Hit-test a point against the bars (inclusive edges, so bar centers,
   * corners and edges all hit). Useful for hover tooltips and selection.
   * @param {number} px - Point x in canvas pixels
   * @param {number} py - Point y in canvas pixels
   * @param {Object} [layout] - Layout to test against (default: last computed layout)
   * @returns {{seriesIndex: number, categoryIndex: number, value: number, color: string}|null}
   */
  hitTest(px, py, layout = this._layout) {
    if (!layout || !Array.isArray(layout.bars)) {
      return null;
    }
    for (const bar of layout.bars) {
      if (
        px >= bar.x &&
        px <= bar.x + bar.width &&
        py >= bar.y &&
        py <= bar.y + bar.height
      ) {
        return {
          seriesIndex: bar.seriesIndex,
          categoryIndex: bar.categoryIndex,
          value: bar.value,
          color: bar.color
        };
      }
    }
    return null;
  }
}
