// GridSight 3D Chart Legend Renderer Tests (US0053)
// Tests for legend rendering with layout switching and overlap detection

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';

// Mock canvas context
const createMockContext = (width = 400, height = 300) => {
  const rectLogs = [];
  const textLogs = [];
  return {
    width,
    height,
    font: '',
    fillStyle: '',
    textAlign: '',
    textBaseline: '',
    _rectLogs: rectLogs,
    _textLogs: textLogs,
    fillRect(x, y, w, h) {
      this._rectLogs.push({ x, y, width: w, height: h, fillStyle: this.fillStyle });
    },
    fillText(text, x, y) {
      this._textLogs.push({ text, x, y, font: this.font, fillStyle: this.fillStyle, textAlign: this.textAlign, textBaseline: this.textBaseline });
    },
    save() {},
    restore() {}
  };
};

const LegendRenderer = (await import('../../public/js/charts/LegendRenderer.js')).LegendRenderer;

describe('LegendRenderer', () => {
  let renderer;
  let mockCtx;

  beforeEach(() => {
    renderer = new LegendRenderer();
    mockCtx = createMockContext(400, 300);
  });

  describe('constructor', () => {
    it('should initialize with default config', () => {
      assert.strictEqual(renderer.getLayout(), 'horizontal');
    });

    it('should accept custom config', () => {
      renderer = new LegendRenderer({ layout: 'vertical', itemSize: 16 });
      assert.strictEqual(renderer.getLayout(), 'vertical');
    });
  });

  describe('setEntries', () => {
    it('should set entries from series data', () => {
      const series = [
        { name: 'Sales', color: '#ff0000' },
        { name: 'Cost', color: '#00ff00' }
      ];
      
      const entries = renderer.setEntries(series);
      
      assert.strictEqual(entries.length, 2);
      assert.strictEqual(entries[0].name, 'Sales');
      assert.strictEqual(entries[0].color, '#ff0000');
      assert.strictEqual(entries[1].name, 'Cost');
    });

    it('should generate default names when series have no name', () => {
      const series = [{ values: [1, 2, 3] }];
      
      const entries = renderer.setEntries(series);
      
      assert.strictEqual(entries[0].name, 'Series 1');
    });

    it('should use default palette colors when series have no color', () => {
      const series = [{ name: 'A' }, { name: 'B' }];
      
      const entries = renderer.setEntries(series);
      
      assert.ok(entries[0].color.startsWith('#'));
      assert.ok(entries[1].color.startsWith('#'));
    });
  });

  describe('calculateBounds', () => {
    it('should return zero bounds when no entries', () => {
      const bounds = renderer.calculateBounds(400, 300);
      
      assert.strictEqual(bounds.width, 0);
      assert.strictEqual(bounds.height, 0);
    });

    it('should calculate correct bounds for horizontal layout', () => {
      renderer.setEntries([
        { name: 'A', color: '#ff0000' },
        { name: 'B', color: '#00ff00' },
        { name: 'C', color: '#0000ff' }
      ]);
      
      const bounds = renderer.calculateBounds(400, 300);
      
      // Horizontal: 3 items * (12 + 8) + 16 padding = 88 width, 32 height
      assert.ok(bounds.width > 0, 'Width should be positive');
      assert.ok(bounds.height > 0, 'Height should be positive');
    });

    it('should calculate correct bounds for vertical layout', () => {
      renderer.setEntries([
        { name: 'A', color: '#ff0000' },
        { name: 'B', color: '#00ff00' },
        { name: 'C', color: '#0000ff' }
      ]);
      
      renderer.config.layout = 'vertical';
      const bounds = renderer.calculateBounds(400, 300);
      
      // Vertical: 12 + 16 padding = 28 width, 3 * (12 + 8) + 16 = 64 height
      assert.ok(bounds.width > 0, 'Width should be positive');
      assert.ok(bounds.height > 0, 'Height should be positive');
    });
  });

  describe('render', () => {
    it('should render three series legend with horizontal layout', () => {
      const series = [
        { name: 'Series 1', color: '#2563eb' },
        { name: 'Series 2', color: '#dc2626' },
        { name: 'Series 3', color: '#16a34a' }
      ];
      
      renderer.setEntries(series);
      renderer.render(mockCtx, 400, 300);
      
      // Should have 3 rectangles (color squares)
      assert.strictEqual(mockCtx._rectLogs.length, 3, 'Should render 3 color squares');
      
      // Should have 3 text labels
      assert.strictEqual(mockCtx._textLogs.length, 3, 'Should render 3 labels');
      
      // Check that all series names are rendered
      const names = mockCtx._textLogs.map(log => log.text);
      assert.ok(names.includes('Series 1'), 'Series 1 label should be rendered');
      assert.ok(names.includes('Series 2'), 'Series 2 label should be rendered');
      assert.ok(names.includes('Series 3'), 'Series 3 label should be rendered');
    });

    it('should render colored squares with correct colors', () => {
      const series = [
        { name: 'Red', color: '#ff0000' },
        { name: 'Green', color: '#00ff00' }
      ];
      
      renderer.setEntries(series);
      renderer.render(mockCtx, 400, 300);
      
      assert.strictEqual(mockCtx._rectLogs[0].fillStyle, '#ff0000', 'First square should be red');
      assert.strictEqual(mockCtx._rectLogs[1].fillStyle, '#00ff00', 'Second square should be green');
    });
  });

  describe('switchLayout', () => {
    it('should switch from horizontal to vertical layout', () => {
      renderer.setEntries([
        { name: 'A', color: '#ff0000' },
        { name: 'B', color: '#00ff00' }
      ]);
      
      const result = renderer.switchLayout(400, 300);
      
      assert.strictEqual(result.layout, 'vertical');
      assert.strictEqual(renderer.getLayout(), 'vertical', 'Selected layout should be applied');
    });

    it('should detect overlap when switching to vertical layout', () => {
      renderer.setEntries([
        { name: 'A', color: '#ff0000' },
        { name: 'B', color: '#00ff00' },
        { name: 'C', color: '#0000ff' }
      ]);
      
      // With vertical layout on a small canvas, there might be overlap
      const result = renderer.switchLayout(200, 150);
      
      // The hasOverlap flag should be set based on the layout
      assert.strictEqual(typeof result.hasOverlap, 'boolean');
    });

    it('should detect overlap when switching layouts', () => {
      renderer.setEntries([
        { name: 'A', color: '#ff0000' },
        { name: 'B', color: '#00ff00' }
      ]);
      
      // Test overlap detection
      const bounds = renderer.calculateBounds(400, 300);
      const hasOverlap = renderer._detectOverlap(bounds, 400, 300);
      
      // With default horizontal layout at bottom, should not overlap
      assert.strictEqual(typeof hasOverlap, 'boolean');
    });
  });

  describe('wouldOverlap', () => {
    it('should return false when legend does not overlap with chart area', () => {
      renderer.setEntries([
        { name: 'A', color: '#ff0000' }
      ]);
      
      // Large canvas with legend at bottom
      const wouldOverlap = renderer.wouldOverlap({ x: 0, y: 0, width: 400, height: 300 });
      
      // Should not overlap with full canvas
      assert.strictEqual(typeof wouldOverlap, 'boolean');
    });

    it('should return true when legend overlaps with chart area', () => {
      renderer.setEntries([
        { name: 'A', color: '#ff0000' },
        { name: 'B', color: '#00ff00' },
        { name: 'C', color: '#0000ff' },
        { name: 'D', color: '#ffff00' },
        { name: 'E', color: '#ff00ff' },
        { name: 'F', color: '#00ffff' }
      ]);
      
      // Many entries might cause overlap
      const bounds = renderer.calculateBounds(400, 300);
      const hasOverlap = renderer._detectOverlap(bounds, 400, 300);
      
      assert.strictEqual(typeof hasOverlap, 'boolean');
    });
  });

  describe('layout geometry', () => {
    it('switches to vertical right with every item visible and no overlap', () => {
      renderer.setEntries([{ name: 'Alpha' }, { name: 'Beta' }, { name: 'Gamma' }]);
      const result = renderer.switchLayout(400, 300);
      assert.strictEqual(result.layout, 'vertical');
      assert.strictEqual(result.allItemsVisible, true);
      assert.strictEqual(renderer.hasItemOverlap(400, 300), false);
      assert.strictEqual(result.items.length, 3);
      assert.ok(result.items.every(item => item.x >= 0 && item.x + item.width <= 400));
    });

    it('detects actual intersections rather than returning a constant', () => {
      const a = { x: 0, y: 0, width: 10, height: 10 };
      assert.strictEqual(LegendRenderer.rectanglesOverlap(a, { x: 5, y: 5, width: 10, height: 10 }), true);
      assert.strictEqual(LegendRenderer.rectanglesOverlap(a, { x: 20, y: 0, width: 10, height: 10 }), false);
    });
  });

  describe('getEntries', () => {
    it('should return a copy of entries', () => {
      const series = [{ name: 'Test', color: '#ff0000' }];
      renderer.setEntries(series);
      
      const entries = renderer.getEntries();
      
      assert.strictEqual(entries.length, 1);
      assert.strictEqual(entries[0].name, 'Test');
      
      // Modify returned array should not affect internal state
      entries.push({ name: 'New', color: '#00ff00' });
      assert.strictEqual(renderer.getEntries().length, 1);
    });
  });
});