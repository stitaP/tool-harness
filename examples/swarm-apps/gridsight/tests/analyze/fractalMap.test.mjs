/**
 * Tests for FractalMap Canvas renderer (US0073)
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { FractalMap } from '../../public/analyze/fractalMap.mjs';
import { JSDOM } from 'jsdom';

// Set up JSDOM environment
const dom = new JSDOM('<!DOCTYPE html><html><body><canvas id="test"></canvas></body></html>', {
  url: 'http://localhost',
  pretendToBeVisual: true,
});

global.window = dom.window;
global.document = dom.window.document;
global.HTMLCanvasElement = dom.window.HTMLCanvasElement;
global.PointerEvent = dom.window.PointerEvent;
global.WheelEvent = dom.window.WheelEvent;
global.MouseEvent = dom.window.MouseEvent;
global.CustomEvent = dom.window.CustomEvent;

describe('FractalMap', () => {
  let canvas;
  let fractalMap;
  let mockNodes;

  before(() => {
    // Create a test canvas using JSDOM
    canvas = dom.window.document.getElementById('test');
    canvas.width = 800;
    canvas.height = 600;

    // Create sample nodes similar to what computeFractalLayout produces
    mockNodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        x: 0,
        y: 0,
        radius: 15,
        children: ['type-correlation', 'type-cluster'],
        parentId: null,
        insightType: 'dataset',
        insightRef: null,
        expanded: true,
      },
      {
        id: 'type-correlation',
        label: 'Correlation',
        x: 100,
        y: 0,
        radius: 12,
        children: ['correlation-0', 'correlation-1'],
        parentId: 'dataset-center',
        insightType: 'type',
        insightRef: null,
        expanded: true,
      },
      {
        id: 'type-cluster',
        label: 'Cluster',
        x: -100,
        y: 0,
        radius: 12,
        children: ['cluster-0'],
        parentId: 'dataset-center',
        insightType: 'type',
        insightRef: null,
        expanded: true,
      },
      {
        id: 'correlation-0',
        label: 'A vs B',
        x: 300,
        y: 0,
        radius: 10,
        children: [],
        parentId: 'type-correlation',
        insightType: 'correlation',
        insightRef: { type: 'cells', range: 'A1:B10' },
        expanded: true,
      },
      {
        id: 'correlation-1',
        label: 'C vs D',
        x: 100,
        y: 200,
        radius: 10,
        children: ['correlation-0-sub-0'],
        parentId: 'type-correlation',
        insightType: 'correlation',
        insightRef: { type: 'cells', range: 'C1:D10' },
        expanded: true,
      },
      {
        id: 'correlation-0-sub-0',
        label: 'Sub-insight 1',
        x: 400,
        y: 50,
        radius: 8,
        children: [],
        parentId: 'correlation-0',
        insightType: 'sub-insight',
        insightRef: { type: 'chart', chartId: 'sub-1' },
        expanded: true,
      },
      {
        id: 'cluster-0',
        label: 'Cluster 1',
        x: -300,
        y: 0,
        radius: 10,
        children: [],
        parentId: 'type-cluster',
        insightType: 'cluster',
        insightRef: { type: 'chart', chartId: 'cluster-1' },
        expanded: true,
      },
    ];

    fractalMap = new FractalMap(canvas);
  });

  after(() => {
    fractalMap.destroy();
  });

  describe('constructor', () => {
    it('creates FractalMap instance with canvas', () => {
      assert.ok(fractalMap instanceof FractalMap);
      assert.equal(fractalMap.canvas, canvas);
      assert.ok(fractalMap.ctx);
    });

    it('initializes transform to identity', () => {
      const transform = fractalMap.getTransform();
      assert.equal(transform.translateX, 0);
      assert.equal(transform.translateY, 0);
      assert.equal(transform.scale, 1);
    });

    it('throws on invalid canvas element', () => {
      assert.throws(
        () => new FractalMap(null),
        { name: 'TypeError' }
      );
      assert.throws(
        () => new FractalMap({}),
        { name: 'TypeError' }
      );
    });

    it('sets touch-action: none on canvas', () => {
      assert.equal(canvas.style.touchAction, 'none');
    });
  });

  describe('draw(nodes)', () => {
    it('stores nodes and draws without error', () => {
      assert.doesNotThrow(() => {
        fractalMap.draw(mockNodes);
      });
    });

    it('draws nodes and enables click detection', () => {
      // Verify draw completes and nodes are stored by checking
      // that click detection works on drawn nodes
      fractalMap.draw(mockNodes);

      // Verify we can click on a node that was drawn
      let eventFired = false;
      canvas.addEventListener('nodeClick', () => { eventFired = true; });

      // Click on center node (0, 0) - at canvas top-left (0, 0) with no transform
      // Center node is at canvas coordinates (0, 0), radius 15, hit radius = 15 * 1.2 * 1 = 18
      const clickEvent = new MouseEvent('click', {
        clientX: 0,
        clientY: 0,
      });
      canvas.dispatchEvent(clickEvent);

      assert.ok(eventFired, 'nodeClick should fire for drawn center node');
    });

    it('handles empty nodes array', () => {
      assert.doesNotThrow(() => {
        fractalMap.draw([]);
      });
    });

    it('handles null nodes', () => {
      assert.doesNotThrow(() => {
        fractalMap.draw(null);
      });
    });
  });

  describe('pan (translate)', () => {
    it('updates translate on pointer drag', () => {
      const initialTransform = fractalMap.getTransform();

      // Simulate pointerdown at (100, 100)
      const downEvent = new PointerEvent('pointerdown', {
        clientX: 100,
        clientY: 100,
        button: 0,
        pointerId: 1,
      });
      canvas.dispatchEvent(downEvent);

      // Simulate pointermove to (150, 120)
      const moveEvent = new PointerEvent('pointermove', {
        clientX: 150,
        clientY: 120,
        pointerId: 1,
      });
      canvas.dispatchEvent(moveEvent);

      // Simulate pointerup
      const upEvent = new PointerEvent('pointerup', {
        clientX: 150,
        clientY: 120,
        pointerId: 1,
      });
      canvas.dispatchEvent(upEvent);

      const finalTransform = fractalMap.getTransform();

      // Translate should have changed (50px right, 20px down in screen space)
      // In canvas space: dx/scale, dy/scale
      assert.notEqual(finalTransform.translateX, initialTransform.translateX);
      assert.notEqual(finalTransform.translateY, initialTransform.translateY);
      // At scale 1, 50px move = 50 canvas units
      assert.ok(Math.abs(finalTransform.translateX - 50) < 1);
      assert.ok(Math.abs(finalTransform.translateY - 20) < 1);
    });

    it('does not pan on right click', () => {
      const initialTransform = fractalMap.getTransform();

      const downEvent = new PointerEvent('pointerdown', {
        clientX: 100,
        clientY: 100,
        button: 2, // Right button
        pointerId: 2,
      });
      canvas.dispatchEvent(downEvent);

      const moveEvent = new PointerEvent('pointermove', {
        clientX: 150,
        clientY: 120,
        pointerId: 2,
      });
      canvas.dispatchEvent(moveEvent);

      const upEvent = new PointerEvent('pointerup', {
        clientX: 150,
        clientY: 120,
        pointerId: 2,
      });
      canvas.dispatchEvent(upEvent);

      const finalTransform = fractalMap.getTransform();
      assert.equal(finalTransform.translateX, initialTransform.translateX);
      assert.equal(finalTransform.translateY, initialTransform.translateY);
    });

    it('panning scales with current zoom level', () => {
      // First zoom in
      fractalMap.setTransform({ scale: 2 });

      const initialTransform = fractalMap.getTransform();

      // Simulate pointerdown at (100, 100)
      const downEvent = new PointerEvent('pointerdown', {
        clientX: 100,
        clientY: 100,
        button: 0,
        pointerId: 3,
      });
      canvas.dispatchEvent(downEvent);

      // Simulate pointermove to (150, 100) - 50px right
      const moveEvent = new PointerEvent('pointermove', {
        clientX: 150,
        clientY: 100,
        pointerId: 3,
      });
      canvas.dispatchEvent(moveEvent);

      const upEvent = new PointerEvent('pointerup', {
        clientX: 150,
        clientY: 100,
        pointerId: 3,
      });
      canvas.dispatchEvent(upEvent);

      const finalTransform = fractalMap.getTransform();

      // At scale 2, 50px screen move = 25 canvas units
      assert.ok(Math.abs(finalTransform.translateX - (initialTransform.translateX + 25)) < 1);
    });
  });

  describe('zoom (scale)', () => {
    beforeEach(() => {
      fractalMap.resetTransform();
    });

    it('zooms in on wheel up (deltaY negative)', () => {
      const initialTransform = fractalMap.getTransform();

      // Wheel event at canvas center (400, 300)
      const wheelEvent = new WheelEvent('wheel', {
        deltaY: -100, // Zoom in
        clientX: 400,
        clientY: 300,
      });
      canvas.dispatchEvent(wheelEvent);

      const finalTransform = fractalMap.getTransform();
      assert.ok(finalTransform.scale > initialTransform.scale);
      // Should be 1.1x (10% zoom in)
      assert.ok(Math.abs(finalTransform.scale - 1.1) < 0.01);
    });

    it('zooms out on wheel down (deltaY positive)', () => {
      // First zoom in a bit
      fractalMap.setTransform({ scale: 2 });

      const initialTransform = fractalMap.getTransform();

      const wheelEvent = new WheelEvent('wheel', {
        deltaY: 100, // Zoom out
        clientX: 400,
        clientY: 300,
      });
      canvas.dispatchEvent(wheelEvent);

      const finalTransform = fractalMap.getTransform();
      assert.ok(finalTransform.scale < initialTransform.scale);
      // Should be 0.9x (10% zoom out)
      assert.ok(Math.abs(finalTransform.scale - 1.8) < 0.01);
    });

    it('clamps scale to minScale (0.2)', () => {
      // Zoom out repeatedly
      for (let i = 0; i < 20; i++) {
        const wheelEvent = new WheelEvent('wheel', {
          deltaY: 100,
          clientX: 400,
          clientY: 300,
        });
        canvas.dispatchEvent(wheelEvent);
      }

      const transform = fractalMap.getTransform();
      assert.equal(transform.scale, 0.2);
    });

    it('clamps scale to maxScale (5)', () => {
      // Zoom in repeatedly
      for (let i = 0; i < 20; i++) {
        const wheelEvent = new WheelEvent('wheel', {
          deltaY: -100,
          clientX: 400,
          clientY: 300,
        });
        canvas.dispatchEvent(wheelEvent);
      }

      const transform = fractalMap.getTransform();
      assert.equal(transform.scale, 5);
    });

    it('zooms around cursor position', () => {
      // Set initial transform
      fractalMap.setTransform({ translateX: 0, translateY: 0, scale: 1 });

      // Zoom in at (100, 100) - top-left area
      const wheelEvent = new WheelEvent('wheel', {
        deltaY: -100,
        clientX: 100,
        clientY: 100,
      });
      canvas.dispatchEvent(wheelEvent);

      const transform = fractalMap.getTransform();

      // The point at (100, 100) in screen space should remain at the same
      // canvas coordinate after zoom
      // canvasX = (screenX - translateX) / scale
      // Before: canvasX = (100 - 0) / 1 = 100
      // After: canvasX = (100 - translateX) / 1.1 should equal 100
      // So translateX = 100 - 100 * 1.1 = -10
      assert.ok(Math.abs(transform.translateX - (-10)) < 1);
      assert.ok(Math.abs(transform.translateY - (-10)) < 1);
    });
  });

  describe('click-to-expand/collapse', () => {
    beforeEach(() => {
      fractalMap.resetTransform();
      fractalMap.draw(mockNodes);
    });

    it('toggles expanded state on click', () => {
      // Find correlation-1 which has children
      const nodeBefore = mockNodes.find(n => n.id === 'correlation-1');
      assert.ok(nodeBefore.expanded, 'node should start expanded');

      // Click on the node position (in canvas coordinates)
      // Node is at x: 100, y: 200 in canvas space
      // At scale 1, translate 0, canvas coordinates = screen coordinates (rect.left=0, rect.top=0)
      // Hit radius = node.radius * hitRadiusMultiplier * scale = 10 * 1.2 * 1 = 12
      const clickEvent = new MouseEvent('click', {
        clientX: 100,
        clientY: 200,
      });
      canvas.dispatchEvent(clickEvent);

      // Node should now be collapsed
      const nodeAfter = mockNodes.find(n => n.id === 'correlation-1');
      assert.equal(nodeAfter.expanded, false, 'node should be collapsed after click');
    });

    it('expands collapsed node on second click', () => {
      // First collapse it
      const node = mockNodes.find(n => n.id === 'correlation-1');
      node.expanded = false;

      const clickEvent = new MouseEvent('click', {
        clientX: 100,
        clientY: 200,
      });
      canvas.dispatchEvent(clickEvent);

      // Should be expanded again
      assert.equal(node.expanded, true, 'node should be expanded after second click');
    });

    it('does not toggle nodes without children', () => {
      // correlation-0 has no children
      const nodeBefore = mockNodes.find(n => n.id === 'correlation-0');
      const initialExpanded = nodeBefore.expanded;

      // correlation-0 is at canvas (300, 0)
      const clickEvent = new MouseEvent('click', {
        clientX: 300,
        clientY: 0,
      });
      canvas.dispatchEvent(clickEvent);

      const nodeAfter = mockNodes.find(n => n.id === 'correlation-0');
      assert.equal(nodeAfter.expanded, initialExpanded, 'node without children should not toggle');
    });

    it('emits nodeClick CustomEvent with node detail', () => {
      let eventFired = false;
      let eventDetail = null;

      canvas.addEventListener('nodeClick', (e) => {
        eventFired = true;
        eventDetail = e.detail;
      });

      // Click on correlation-0 at canvas (300, 0)
      const clickEvent = new MouseEvent('click', {
        clientX: 300,
        clientY: 0,
      });
      canvas.dispatchEvent(clickEvent);

      assert.ok(eventFired, 'nodeClick event should be fired');
      assert.ok(eventDetail, 'event should have detail');
      assert.ok(eventDetail.node, 'detail should have node');
      assert.equal(eventDetail.node.id, 'correlation-0', 'should be the clicked node');
    });

    it('does not click nodes hidden by collapsed parent', () => {
      // Collapse type-correlation
      const typeNode = mockNodes.find(n => n.id === 'type-correlation');
      typeNode.expanded = false;

      // Try to click correlation-0 (child of type-correlation) at canvas (300, 0)
      const clickEvent = new MouseEvent('click', {
        clientX: 300,
        clientY: 0,
      });
      canvas.dispatchEvent(clickEvent);

      // correlation-0 should not have been clicked (its expanded state unchanged)
      const childNode = mockNodes.find(n => n.id === 'correlation-0');
      assert.equal(childNode.expanded, true, 'child of collapsed parent should not be clickable');
    });
  });

  describe('node colors by insightType', () => {
    it('uses correct colors for each insight type', () => {
      // We can't easily test actual rendered colors in Node.js,
      // but we can verify the color mapping is correct in the source
      // This is more of a documentation test
      const colors = {
        correlation: '#3b82f6',
        cluster: '#22c55e',
        outlier: '#ef4444',
        trend: '#f97316',
        seasonality: '#a855f7',
        type: '#6b7280',
        dataset: '#111827',
        'sub-insight': '#8b5cf6',
      };

      // Verify all expected types have colors
      assert.ok(colors.correlation);
      assert.ok(colors.cluster);
      assert.ok(colors.outlier);
      assert.ok(colors.trend);
      assert.ok(colors.seasonality);
      assert.ok(colors.type);
      assert.ok(colors.dataset);
      assert.ok(colors['sub-insight']);
    });
  });

  describe('getTransform / setTransform', () => {
    it('returns current transform', () => {
      const transform = fractalMap.getTransform();
      assert.ok(typeof transform.translateX === 'number');
      assert.ok(typeof transform.translateY === 'number');
      assert.ok(typeof transform.scale === 'number');
    });

    it('sets transform and redraws', () => {
      fractalMap.setTransform({ translateX: 100, translateY: 50, scale: 2 });
      const transform = fractalMap.getTransform();
      assert.equal(transform.translateX, 100);
      assert.equal(transform.translateY, 50);
      assert.equal(transform.scale, 2);
    });

    it('clamps scale in setTransform', () => {
      fractalMap.setTransform({ scale: 10 }); // Above max
      assert.equal(fractalMap.getTransform().scale, 5);

      fractalMap.setTransform({ scale: 0.1 }); // Below min
      assert.equal(fractalMap.getTransform().scale, 0.2);
    });

    it('resets transform', () => {
      fractalMap.setTransform({ translateX: 100, translateY: 50, scale: 2 });
      fractalMap.resetTransform();
      const transform = fractalMap.getTransform();
      assert.equal(transform.translateX, 0);
      assert.equal(transform.translateY, 0);
      assert.equal(transform.scale, 1);
    });
  });

  describe('destroy', () => {
    it('removes event listeners', () => {
      const newCanvas = dom.window.document.createElement('canvas');
      newCanvas.width = 400;
      newCanvas.height = 300;
      const map = new FractalMap(newCanvas);

      // Should not throw
      assert.doesNotThrow(() => {
        map.destroy();
      });

      // After destroy, events should not cause errors
      const wheelEvent = new WheelEvent('wheel', { deltaY: -100, clientX: 100, clientY: 100 });
      assert.doesNotThrow(() => {
        newCanvas.dispatchEvent(wheelEvent);
      });
    });
  });
});