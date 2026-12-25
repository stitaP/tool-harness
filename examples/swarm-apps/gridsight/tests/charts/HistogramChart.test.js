import test from 'node:test';
import assert from 'node:assert/strict';
import { LinearScale } from '../../src/charts/scales.js';
import { HistogramChart, BinAlgorithm, sturgesBinCount, scottBinCount, freedmanDiaconisBinCount, computeBinCount, computeBins } from '../../src/charts/HistogramChart.js';

// Test helper to create scales for a 400x300 chart
function createTestScales() {
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };
  // xScale maps data values [0, 100] to pixel positions [50, 450]
  const xScale = new LinearScale([0, 100], [50, 450]);
  // yScale maps frequency/density [0, 50] to pixel positions [330, 30] (inverted for screen)
  const yScale = new LinearScale([0, 50], [330, 30]);
  return { xScale, yScale, chartBounds };
}

// Mock canvas context for testing
function makeCtx(calls) {
  const ctx = {
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: '',
    beginPath: () => calls.push('beginPath'),
    moveTo: (x, y) => calls.push({ name: 'moveTo', args: [x, y] }),
    lineTo: (x, y) => calls.push({ name: 'lineTo', args: [x, y] }),
    rect: (x, y, w, h) => calls.push({ name: 'rect', args: [x, y, w, h] }),
    closePath: () => calls.push('closePath'),
    fill: () => calls.push({ name: 'fill', fillStyle: ctx.fillStyle, globalAlpha: ctx.globalAlpha }),
    stroke: () => calls.push({ name: 'stroke', strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }),
  };
  return ctx;
}

// ============================================================
// Bin Algorithm Tests
// ============================================================

test('sturgesBinCount: normal data returns correct bin count', () => {
  // n=100, log2(100) ≈ 6.64, +1 = 7.64, ceil = 8
  const data = Array.from({ length: 100 }, (_, i) => i);
  assert.equal(sturgesBinCount(data), 8);
});

test('sturgesBinCount: small data returns at least 1', () => {
  assert.equal(sturgesBinCount([1]), 1);
  assert.equal(sturgesBinCount([1, 2]), 2);
  // n=3: log2(3) + 1 = 1.58 + 1 = 2.58, ceil = 3
  assert.equal(sturgesBinCount([1, 2, 3]), 3);
});

test('scottBinCount: uniform data returns correct bin count', () => {
  // Uniform data from 0 to 100, n=1000
  // sigma ≈ 28.87, binWidth = 3.5 * 28.87 * 1000^(-1/3) ≈ 3.5 * 28.87 * 0.1 ≈ 10.1
  // range = 100, bins = ceil(100/10.1) = 10
  const data = Array.from({ length: 1000 }, (_, i) => i * 0.1);
  const bins = scottBinCount(data);
  assert.ok(bins >= 8 && bins <= 12, `Scott bins: ${bins}, expected ~10`);
});

test('scottBinCount: single value returns 1', () => {
  assert.equal(scottBinCount([5]), 1);
  assert.equal(scottBinCount([5, 5, 5]), 1);
});

test('freedmanDiaconisBinCount: skewed data returns correct bin count', () => {
  // Exponentially distributed data (skewed)
  const data = Array.from({ length: 1000 }, () => -Math.log(Math.random()) * 10);
  const bins = freedmanDiaconisBinCount(data);
  // FD rule can produce more bins for skewed data with small IQR
  assert.ok(bins >= 5 && bins <= 50, `FD bins: ${bins}, expected reasonable range`);
});

test('freedmanDiaconisBinCount: single value returns 1', () => {
  assert.equal(freedmanDiaconisBinCount([5]), 1);
  assert.equal(freedmanDiaconisBinCount([5, 5, 5]), 1);
});

test('computeBinCount: defaults to Sturges', () => {
  const data = Array.from({ length: 100 }, (_, i) => i);
  assert.equal(computeBinCount(data), 8);
  assert.equal(computeBinCount(data, BinAlgorithm.STURGES), 8);
});

test('computeBinCount: Scott algorithm', () => {
  const data = Array.from({ length: 1000 }, (_, i) => i * 0.1);
  const bins = computeBinCount(data, BinAlgorithm.SCOTT);
  assert.ok(bins >= 8 && bins <= 12);
});

test('computeBinCount: Freedman-Diaconis algorithm', () => {
  const data = Array.from({ length: 1000 }, () => -Math.log(Math.random()) * 10);
  const bins = computeBinCount(data, BinAlgorithm.FREEDMAN_DIACONIS);
  // FD rule can produce more bins for skewed data with small IQR
  assert.ok(bins >= 5 && bins <= 50);
});

// ============================================================
// computeBins Tests
// ============================================================

test('computeBins: basic binning with exact edges', () => {
  const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const result = computeBins(data, 5);
  
  assert.equal(result.binCount, 5);
  assert.equal(result.min, 1);
  assert.equal(result.max, 10);
  assert.equal(result.binWidth, 1.8); // (10-1)/5 = 1.8
  
  // Check bin edges
  assert.equal(result.bins[0].start, 1);
  assert.equal(result.bins[0].end, 2.8);
  assert.equal(result.bins[4].start, 8.2);
  assert.equal(result.bins[4].end, 10);
  
  // Check counts sum to total
  const totalCount = result.bins.reduce((sum, b) => sum + b.count, 0);
  assert.equal(totalCount, 10);
});

test('computeBins: density mode - area sums to 1', () => {
  const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const result = computeBins(data, 5);
  
  // Sum of (density * binWidth) should equal 1
  let totalArea = 0;
  for (const bin of result.bins) {
    totalArea += bin.density * result.binWidth;
  }
  assert.ok(Math.abs(totalArea - 1) < 1e-10, `Total area: ${totalArea}, expected 1`);
});

test('computeBins: single value creates single bin', () => {
  const data = [5, 5, 5, 5];
  const result = computeBins(data, 10);
  
  assert.equal(result.binCount, 1);
  assert.equal(result.bins.length, 1);
  assert.equal(result.bins[0].count, 4);
  assert.equal(result.bins[0].density, 1); // density = count / (total * 0) but we handle range=0
});

test('computeBins: max value goes in last bin', () => {
  const data = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const result = computeBins(data, 5);
  
  // Bin width = 2, bins: [0,2), [2,4), [4,6), [6,8), [8,10]
  // Values 8, 9 go in bin 4 (index = floor(8/2)=4, floor(9/2)=4)
  // Value 10 (max) also goes in bin 4
  // So bin 4 has 3 values: 8, 9, 10
  assert.equal(result.bins[4].count, 3); // 8, 9, and 10
});

test('computeBins: empty data returns empty bins', () => {
  const result = computeBins([], 5);
  assert.equal(result.bins.length, 0);
  assert.equal(result.binCount, 0);
});

// ============================================================
// HistogramChart Constructor Tests
// ============================================================

test('HistogramChart: constructor requires valid xScale and yScale', () => {
  const xScale = new LinearScale([0, 100], [0, 400]);
  const yScale = new LinearScale([0, 50], [300, 0]);
  
  // Valid construction
  const chart = new HistogramChart({ xScale, yScale });
  assert.ok(chart instanceof HistogramChart);
  
  // Missing xScale
  assert.throws(
    () => new HistogramChart({ yScale }),
    /xScale must be a Scale instance/
  );
  
  // Missing yScale
  assert.throws(
    () => new HistogramChart({ xScale }),
    /yScale must be a Scale instance/
  );
  
  // Invalid mode
  assert.throws(
    () => new HistogramChart({ xScale, yScale, mode: 'invalid' }),
    /mode must be "frequency" or "density"/
  );
  
  // Invalid opacity
  assert.throws(
    () => new HistogramChart({ xScale, yScale, opacity: 1.5 }),
    /opacity must be a number between 0 and 1/
  );
  
  // Invalid edgeWidth
  assert.throws(
    () => new HistogramChart({ xScale, yScale, edgeWidth: -1 }),
    /edgeWidth must be a non-negative number/
  );
});

test('HistogramChart: constructor sets defaults', () => {
  const xScale = new LinearScale([0, 100], [0, 400]);
  const yScale = new LinearScale([0, 50], [300, 0]);
  const chart = new HistogramChart({ xScale, yScale });
  
  assert.equal(chart.mode, 'frequency');
  assert.equal(chart.binAlgorithm, BinAlgorithm.STURGES);
  assert.equal(chart.binCount, undefined);
  assert.equal(chart.barColor, '#2563eb');
  assert.equal(chart.edgeColor, '#1e40af');
  assert.equal(chart.edgeWidth, 1);
  assert.equal(chart.opacity, 0.8);
});

test('HistogramChart: constructor accepts custom options', () => {
  const xScale = new LinearScale([0, 100], [0, 400]);
  const yScale = new LinearScale([0, 50], [300, 0]);
  const chart = new HistogramChart({
    xScale,
    yScale,
    mode: 'density',
    binAlgorithm: BinAlgorithm.SCOTT,
    binCount: 20,
    barColor: '#ff0000',
    edgeColor: '#00ff00',
    edgeWidth: 2,
    opacity: 0.5,
  });
  
  assert.equal(chart.mode, 'density');
  assert.equal(chart.binAlgorithm, BinAlgorithm.SCOTT);
  assert.equal(chart.binCount, 20);
  assert.equal(chart.barColor, '#ff0000');
  assert.equal(chart.edgeColor, '#00ff00');
  assert.equal(chart.edgeWidth, 2);
  assert.equal(chart.opacity, 0.5);
});

// ============================================================
// HistogramChart.computeLayout Tests
// ============================================================

test('HistogramChart.computeLayout: frequency mode with normal data', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, mode: 'frequency', binCount: 5 });
  
  // Normal-like data centered around 50
  const data = [40, 42, 45, 48, 50, 50, 52, 55, 58, 60];
  const layout = chart.computeLayout(data, chartBounds);
  
  assert.equal(layout.mode, 'frequency');
  assert.equal(layout.binCount, 5);
  assert.equal(layout.totalCount, 10);
  assert.equal(layout.bars.length, 5);
  assert.ok(layout.baseline === yScale.map(0));
  
  // Check bar structure
  for (const bar of layout.bars) {
    assert.ok(typeof bar.x === 'number');
    assert.ok(typeof bar.y === 'number');
    assert.ok(typeof bar.width === 'number');
    assert.ok(typeof bar.height === 'number');
    assert.ok(typeof bar.start === 'number');
    assert.ok(typeof bar.end === 'number');
    assert.ok(typeof bar.count === 'number');
    assert.ok(typeof bar.density === 'number');
    assert.ok(typeof bar.value === 'number');
    assert.ok(typeof bar.index === 'number');
    assert.equal(bar.value, bar.count); // frequency mode
  }
  
  // Sum of counts should equal total
  const totalCount = layout.bars.reduce((sum, b) => sum + b.count, 0);
  assert.equal(totalCount, 10);
});

test('HistogramChart.computeLayout: density mode area sums to 1', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, mode: 'density', binCount: 5 });
  
  const data = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  const layout = chart.computeLayout(data, chartBounds);
  
  assert.equal(layout.mode, 'density');
  
  // In density mode, bar.value should be density
  for (const bar of layout.bars) {
    assert.equal(bar.value, bar.density);
  }
  
  // Verify area = sum(density * binWidth) = 1
  const binWidth = layout.binWidth;
  let totalArea = 0;
  for (const bar of layout.bars) {
    totalArea += bar.density * binWidth;
  }
  assert.ok(Math.abs(totalArea - 1) < 1e-10, `Total area: ${totalArea}, expected 1`);
});

test('HistogramChart.computeLayout: automatic bin selection (Sturges)', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, binAlgorithm: BinAlgorithm.STURGES });
  
  // 100 data points -> Sturges gives 8 bins
  const data = Array.from({ length: 100 }, (_, i) => i);
  const layout = chart.computeLayout(data, chartBounds);
  
  assert.equal(layout.binCount, 8);
  assert.equal(layout.bars.length, 8);
});

test('HistogramChart.computeLayout: automatic bin selection (Scott)', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, binAlgorithm: BinAlgorithm.SCOTT });
  
  const data = Array.from({ length: 1000 }, (_, i) => i * 0.1);
  const layout = chart.computeLayout(data, chartBounds);
  
  assert.ok(layout.binCount >= 8 && layout.binCount <= 12);
  assert.equal(layout.bars.length, layout.binCount);
});

test('HistogramChart.computeLayout: automatic bin selection (Freedman-Diaconis)', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, binAlgorithm: BinAlgorithm.FREEDMAN_DIACONIS });
  
  // Use fixed seed for reproducible results
  const data = Array.from({ length: 1000 }, (_, i) => {
    // Simple pseudo-random for reproducibility
    const x = Math.sin(i) * 10000;
    return -Math.log((x - Math.floor(x)) || 0.5) * 10;
  });
  const layout = chart.computeLayout(data, chartBounds);
  
  // FD rule can produce more bins for skewed data with small IQR
  assert.ok(layout.binCount >= 5 && layout.binCount <= 50);
  assert.equal(layout.bars.length, layout.binCount);
});

test('HistogramChart.computeLayout: manual binCount overrides algorithm', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, binAlgorithm: BinAlgorithm.STURGES, binCount: 15 });
  
  const data = Array.from({ length: 100 }, (_, i) => i);
  const layout = chart.computeLayout(data, chartBounds);
  
  assert.equal(layout.binCount, 15);
  assert.equal(layout.bars.length, 15);
});

test('HistogramChart.computeLayout: filters non-finite values', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, binCount: 5 });
  
  const data = [1, 2, NaN, 3, Infinity, 4, -Infinity, 5];
  const layout = chart.computeLayout(data, chartBounds);
  
  assert.equal(layout.totalCount, 5); // Only 5 valid values
  assert.equal(layout.bars.length, 5);
});

test('HistogramChart.computeLayout: empty data returns empty layout', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale });
  
  const layout = chart.computeLayout([], chartBounds);
  
  assert.equal(layout.bars.length, 0);
  assert.equal(layout.bins.length, 0);
  assert.equal(layout.totalCount, 0);
});

test('HistogramChart.computeLayout: throws on non-array data', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale });
  
  assert.throws(
    () => chart.computeLayout('not an array', chartBounds),
    /data must be an array/
  );
});

test('HistogramChart.computeLayout: bar edges align exactly to bin boundaries', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, binCount: 4 });
  
  const data = [0, 25, 50, 75, 100];
  const layout = chart.computeLayout(data, chartBounds);
  
  // Bin width = 25, bins: [0,25), [25,50), [50,75), [75,100]
  // Check that bar x positions match bin start edges exactly
  for (let i = 0; i < 4; i++) {
    const bar = layout.bars[i];
    const expectedX = xScale.map(i * 25);
    const expectedXEnd = xScale.map((i + 1) * 25);
    const expectedWidth = Math.abs(expectedXEnd - expectedX);
    
    assert.equal(bar.x, expectedX, `Bar ${i} x position`);
    assert.equal(bar.width, expectedWidth, `Bar ${i} width`);
    assert.equal(bar.start, i * 25, `Bar ${i} start edge`);
    assert.equal(bar.end, (i + 1) * 25, `Bar ${i} end edge`);
  }
});

// ============================================================
// HistogramChart.render Tests
// ============================================================

test('HistogramChart.render: draws bars in frequency mode', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, mode: 'frequency', binCount: 3 });
  
  const data = [10, 20, 30, 40, 50, 60, 70, 80, 90];
  const layout = chart.computeLayout(data, chartBounds);
  
  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);
  
  assert.ok(calls.includes('save'));
  assert.ok(calls.includes('restore'));
  
  // Should have rect calls for each bar
  const rectCalls = calls.filter(c => c && c.name === 'rect');
  assert.equal(rectCalls.length, 3, 'Should have 3 rect calls for 3 bars');
  
  // Should have fill calls
  const fillCalls = calls.filter(c => c && c.name === 'fill');
  assert.equal(fillCalls.length, 3, 'Should have 3 fill calls');
  
  // Should have stroke calls (edgeWidth > 0)
  const strokeCalls = calls.filter(c => c && c.name === 'stroke');
  assert.equal(strokeCalls.length, 3, 'Should have 3 stroke calls');
});

test('HistogramChart.render: draws bars in density mode', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, mode: 'density', binCount: 3 });
  
  const data = [10, 20, 30, 40, 50, 60, 70, 80, 90];
  const layout = chart.computeLayout(data, chartBounds);
  
  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);
  
  const rectCalls = calls.filter(c => c && c.name === 'rect');
  assert.equal(rectCalls.length, 3);
});

test('HistogramChart.render: uses custom colors and opacity', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ 
    xScale, yScale, 
    binCount: 2,
    barColor: '#ff0000',
    edgeColor: '#00ff00',
    edgeWidth: 2,
    opacity: 0.5,
  });
  
  const data = [10, 20, 30, 40];
  const layout = chart.computeLayout(data, chartBounds);
  
  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);
  
  const fillCalls = calls.filter(c => c && c.name === 'fill');
  assert.equal(fillCalls[0].fillStyle, '#ff0000');
  assert.equal(fillCalls[0].globalAlpha, 0.5);
  
  const strokeCalls = calls.filter(c => c && c.name === 'stroke');
  assert.equal(strokeCalls[0].strokeStyle, '#00ff00');
  assert.equal(strokeCalls[0].lineWidth, 2);
});

test('HistogramChart.render: skips bars with zero width or height', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, binCount: 3 });
  
  // All same value -> range=0, computeBins returns single bin with width=0
  const data = [50, 50, 50, 50, 50];
  const layout = chart.computeLayout(data, chartBounds);
  
  // When range=0, computeBins returns 1 bin (binCount: 1) with width=0
  assert.equal(layout.binCount, 1);
  assert.equal(layout.bars.length, 1);
  assert.equal(layout.bars[0].width, 0); // width is 0 when range=0
  
  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);
  
  // Bar with width=0 is skipped in render
  const rectCalls = calls.filter(c => c && c.name === 'rect');
  assert.equal(rectCalls.length, 0);
  
  // Test with normal data - all bars have width > 0
  const data2 = [10, 20, 30, 40, 50];
  const chart2 = new HistogramChart({ xScale, yScale, binCount: 5 });
  const layout2 = chart2.computeLayout(data2, chartBounds);
  
  const calls2 = [];
  const ctx2 = makeCtx(calls2);
  chart2.render(ctx2, layout2);
  
  // All 5 bars have data, so all should be rendered
  const rectCalls2 = calls2.filter(c => c && c.name === 'rect');
  assert.equal(rectCalls2.length, 5);
});

test('HistogramChart.render: throws on invalid context', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale });
  const data = [1, 2, 3];
  const layout = chart.computeLayout(data, chartBounds);
  
  assert.throws(() => chart.render(null, layout), /A valid CanvasRenderingContext2D is required/);
  assert.throws(() => chart.render({}, layout), /A valid CanvasRenderingContext2D is required/);
});

test('HistogramChart.render: throws on invalid layout', () => {
  const { xScale, yScale } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale });
  
  assert.throws(() => chart.render(makeCtx([]), null), /A valid layout object is required/);
  assert.throws(() => chart.render(makeCtx([]), {}), /A valid layout object is required/);
});

// ============================================================
// HistogramChart.getNearestBar Tests
// ============================================================

test('HistogramChart.getNearestBar: returns nearest bar', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, binCount: 3 });
  
  const data = [10, 20, 30, 40, 50, 60, 70, 80, 90];
  const layout = chart.computeLayout(data, chartBounds);
  
  // Click near the center of the middle bar
  const middleBar = layout.bars[1];
  const centerX = middleBar.x + middleBar.width / 2;
  const centerY = middleBar.y + middleBar.height / 2;
  
  const nearest = chart.getNearestBar(centerX, centerY, layout);
  assert.ok(nearest);
  assert.equal(nearest.index, 1);
});

test('HistogramChart.getNearestBar: returns null for empty layout', () => {
  const { xScale, yScale } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale });
  
  assert.equal(chart.getNearestBar(100, 100, { bars: [] }), null);
  assert.equal(chart.getNearestBar(100, 100, undefined), null);
  assert.equal(chart.getNearestBar(100, 100, null), null);
  assert.equal(chart.getNearestBar(100, 100, {}), null);
});

// ============================================================
// HistogramChart Mode/Algorithm Setters
// ============================================================

test('HistogramChart.setMode: switches between frequency and density', () => {
  const { xScale, yScale } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, mode: 'frequency' });
  
  assert.equal(chart.getMode(), 'frequency');
  
  chart.setMode('density');
  assert.equal(chart.getMode(), 'density');
  
  chart.setMode('frequency');
  assert.equal(chart.getMode(), 'frequency');
});

test('HistogramChart.setMode: throws on invalid mode', () => {
  const { xScale, yScale } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale });
  
  assert.throws(() => chart.setMode('invalid'), /mode must be "frequency" or "density"/);
});

test('HistogramChart.setBinAlgorithm: switches algorithm', () => {
  const { xScale, yScale } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, binAlgorithm: BinAlgorithm.STURGES });
  
  assert.equal(chart.getBinAlgorithm(), BinAlgorithm.STURGES);
  
  chart.setBinAlgorithm(BinAlgorithm.SCOTT);
  assert.equal(chart.getBinAlgorithm(), BinAlgorithm.SCOTT);
  
  chart.setBinAlgorithm(BinAlgorithm.FREEDMAN_DIACONIS);
  assert.equal(chart.getBinAlgorithm(), BinAlgorithm.FREEDMAN_DIACONIS);
});

test('HistogramChart.setBinAlgorithm: throws on invalid algorithm', () => {
  const { xScale, yScale } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale });
  
  assert.throws(() => chart.setBinAlgorithm('invalid'), /Invalid bin algorithm/);
});

// ============================================================
// Integration Tests
// ============================================================

test('HistogramChart: live updates when data range changes', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, binAlgorithm: BinAlgorithm.STURGES });
  
  // Initial data
  const data1 = Array.from({ length: 50 }, (_, i) => i);
  const layout1 = chart.computeLayout(data1, chartBounds);
  assert.equal(layout1.binCount, 7); // Sturges for n=50: ceil(log2(50)+1) = ceil(5.64+1) = 7
  
  // More data -> more bins
  const data2 = Array.from({ length: 200 }, (_, i) => i);
  const layout2 = chart.computeLayout(data2, chartBounds);
  assert.equal(layout2.binCount, 9); // Sturges for n=200: ceil(log2(200)+1) = ceil(7.64+1) = 9
  
  // Different range but same count
  const data3 = Array.from({ length: 50 }, (_, i) => i * 10); // 0 to 490
  const layout3 = chart.computeLayout(data3, chartBounds);
  assert.equal(layout3.binCount, 7);
  assert.equal(layout3.binWidth, 70); // 490/7 = 70
});

test('HistogramChart: bar heights match computed frequencies', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new HistogramChart({ xScale, yScale, mode: 'frequency', binCount: 2 });
  
  // Data: 3 values in [0,50), 2 values in [50,100]
  const data = [10, 20, 30, 60, 70];
  const layout = chart.computeLayout(data, chartBounds);
  
  // Bar 0: count=3, Bar 1: count=2
  assert.equal(layout.bars[0].count, 3);
  assert.equal(layout.bars[1].count, 2);
  
  // Heights should be proportional to counts
  const baseline = layout.baseline;
  const height0 = Math.abs(baseline - yScale.map(3));
  const height1 = Math.abs(baseline - yScale.map(2));
  
  assert.equal(layout.bars[0].height, height0);
  assert.equal(layout.bars[1].height, height1);
});

test('HistogramChart: bar heights match computed densities', () => {
  const { xScale, chartBounds } = createTestScales();
  // Use a yScale appropriate for density values (small numbers)
  const yScale = new LinearScale([0, 0.02], [330, 30]);
  const chart = new HistogramChart({ xScale, yScale, mode: 'density', binCount: 2 });
  
  // Data spanning [0, 100] so binWidth = 50
  const data = [10, 20, 30, 60, 70];
  const layout = chart.computeLayout(data, chartBounds);
  
  // Data range is [10, 70], binWidth = (70-10)/2 = 30
  // Bin 0: [10, 40) - values 10, 20, 30 (count=3)
  // Bin 1: [40, 70] - values 60, 70 (count=2)
  // Density = count / (total * binWidth)
  // total = 5, binWidth = 30
  // Bar 0: density = 3 / (5 * 30) = 0.02
  // Bar 1: density = 2 / (5 * 30) = 0.01333...
  const expectedDensity0 = 3 / (5 * 30);
  const expectedDensity1 = 2 / (5 * 30);
  
  assert.ok(Math.abs(layout.bars[0].density - expectedDensity0) < 1e-10);
  assert.ok(Math.abs(layout.bars[1].density - expectedDensity1) < 1e-10);
  
  // Heights should be proportional to densities
  const baseline = layout.baseline;
  const height0 = Math.abs(baseline - yScale.map(expectedDensity0));
  const height1 = Math.abs(baseline - yScale.map(expectedDensity1));
  
  assert.equal(layout.bars[0].height, height0);
  assert.equal(layout.bars[1].height, height1);
});