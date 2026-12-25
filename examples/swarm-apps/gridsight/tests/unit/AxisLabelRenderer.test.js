// GridSight 3D Chart Axis Label Renderer Tests (US0053)
// Tests for axis label rendering with camera angles

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';

// Mock canvas context
const createMockContext = (width = 400, height = 300) => {
  const textLogs = [];
  return {
    width,
    height,
    font: '',
    fillStyle: '',
    textAlign: '',
    textBaseline: '',
    _textLogs: textLogs,
    fillText(text, x, y) {
      this._textLogs.push({ text, x, y, font: this.font, fillStyle: this.fillStyle, textAlign: this.textAlign, textBaseline: this.textBaseline });
    },
    save() {},
    restore() {}
  };
};

// Create a simple perspective projection matrix (OpenGL style, row-major)
const createProjectionMatrix = (fov = 45 * Math.PI / 180, aspect = 400 / 300, near = 0.1, far = 1000) => {
  const f = 1.0 / Math.tan(fov / 2);
  const nf = 1 / (far - near);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, -(far + near) * nf, -1,
    0, 0, -2 * far * near * nf, 0
  ]);
};

// Create a lookAt view matrix
const createLookAtViewMatrix = (eye, center, up) => {
  const f = [
    center[0] - eye[0],
    center[1] - eye[1],
    center[2] - eye[2]
  ];
  const flen = Math.sqrt(f[0]*f[0] + f[1]*f[1] + f[2]*f[2]);
  f[0] /= flen; f[1] /= flen; f[2] /= flen;

  const s = [
    f[1] * up[2] - f[2] * up[1],
    f[2] * up[0] - f[0] * up[2],
    f[0] * up[1] - f[1] * up[0]
  ];
  const slen = Math.sqrt(s[0]*s[0] + s[1]*s[1] + s[2]*s[2]);
  s[0] /= slen; s[1] /= slen; s[2] /= slen;

  const u = [
    s[1] * f[2] - s[2] * f[1],
    s[2] * f[0] - s[0] * f[2],
    s[0] * f[1] - s[1] * f[0]
  ];

  const tx = -(s[0] * eye[0] + s[1] * eye[1] + s[2] * eye[2]);
  const ty = -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]);
  const tz = -(-f[0] * eye[0] + -f[1] * eye[1] + -f[2] * eye[2]);

  return new Float32Array([
    s[0], u[0], -f[0], 0,
    s[1], u[1], -f[1], 0,
    s[2], u[2], -f[2], 0,
    tx, ty, tz, 1
  ]);
};

const AxisLabelRenderer = (await import('../../public/js/charts/AxisLabelRenderer.js')).AxisLabelRenderer;

describe('AxisLabelRenderer', () => {
  let renderer;
  let mockCtx;
  let projectionMatrix;

  beforeEach(() => {
    renderer = new AxisLabelRenderer();
    mockCtx = createMockContext(400, 300);
    projectionMatrix = createProjectionMatrix();
  });

  describe('projectToScreen', () => {
    it('should project a point in front of camera to visible screen coordinates', () => {
      // Camera at (0, 0, 10) looking at origin
      const viewMatrix = createLookAtViewMatrix([0, 0, 10], [0, 0, 0], [0, 1, 0]);
      
      // Point at origin should be in the center
      const result = renderer.projectToScreen([0, 0, 0], viewMatrix, projectionMatrix, 400, 300);
      
      assert.ok(result.visible, 'Point at origin should be visible');
      assert.ok(Math.abs(result.x - 200) < 50, `X should be near center (200), got ${result.x}`);
      assert.ok(Math.abs(result.y - 150) < 50, `Y should be near center (150), got ${result.y}`);
    });

    it('should mark points behind camera as not visible', () => {
      // Camera at (0, 0, 10) looking at origin
      const viewMatrix = createLookAtViewMatrix([0, 0, 10], [0, 0, 0], [0, 1, 0]);
      
      // Point beyond the camera at z = 20 (camera is at z = 10).
      const result = renderer.projectToScreen([0, 0, 20], viewMatrix, projectionMatrix, 400, 300);
      
      assert.ok(!result.visible, 'Point behind camera should not be visible');
    });
  });

  describe('render', () => {
    it('should render X axis label at correct position when camera at (0,0,10)', () => {
      // Camera at (0, 0, 10) looking at origin
      const viewMatrix = createLookAtViewMatrix([0, 0, 10], [0, 0, 0], [0, 1, 0]);
      
      const context = {
        ctx: mockCtx,
        width: 400,
        height: 300,
        viewMatrix,
        projectionMatrix
      };

      renderer.render(context, { xMin: -5, xMax: 5, yMin: -3, yMax: 3, zMin: 0, zMax: 10 });

      // Check that X label was rendered
      const xLabel = mockCtx._textLogs.find(log => log.text === 'X');
      assert.ok(xLabel, 'X label should be rendered');
      // X label should be at the bottom center
      assert.ok(xLabel.x > 150 && xLabel.x < 250, `X label X should be near center, got ${xLabel.x}`);
    });

    it('should render Y axis label at correct position when camera at (0,0,10)', () => {
      // Camera at (0, 0, 10) looking at origin
      const viewMatrix = createLookAtViewMatrix([0, 0, 10], [0, 0, 0], [0, 1, 0]);
      
      const context = {
        ctx: mockCtx,
        width: 400,
        height: 300,
        viewMatrix,
        projectionMatrix
      };

      renderer.render(context, { xMin: -5, xMax: 5, yMin: -3, yMax: 3, zMin: 0, zMax: 10 });

      // Check that Y label was rendered
      const yLabel = mockCtx._textLogs.find(log => log.text === 'Y');
      assert.ok(yLabel, 'Y label should be rendered');
      // Y label should be on the left side
      assert.ok(yLabel.textAlign === 'right', 'Y label should be right-aligned');
    });

    it('should render Z axis label at correct position when camera at (0,0,10)', () => {
      // Camera at (0, 0, 10) looking at origin
      const viewMatrix = createLookAtViewMatrix([0, 0, 10], [0, 0, 0], [0, 1, 0]);
      
      const context = {
        ctx: mockCtx,
        width: 400,
        height: 300,
        viewMatrix,
        projectionMatrix
      };

      renderer.render(context, { xMin: -5, xMax: 5, yMin: -3, yMax: 3, zMin: 0, zMax: 10 });

      // Check that Z label was rendered
      const zLabel = mockCtx._textLogs.find(log => log.text === 'Z');
      assert.ok(zLabel, 'Z label should be rendered');
    });

    it('should use custom label text when provided', () => {
      renderer = new AxisLabelRenderer({ xLabel: 'Time', yLabel: 'Value', zLabel: 'Category' });
      
      const viewMatrix = createLookAtViewMatrix([0, 0, 10], [0, 0, 0], [0, 1, 0]);
      
      const context = {
        ctx: mockCtx,
        width: 400,
        height: 300,
        viewMatrix,
        projectionMatrix
      };

      renderer.render(context, { xMin: -5, xMax: 5, yMin: -3, yMax: 3, zMin: 0, zMax: 10 });

      assert.ok(mockCtx._textLogs.some(log => log.text === 'Time'), 'Time label should be rendered');
      assert.ok(mockCtx._textLogs.some(log => log.text === 'Value'), 'Value label should be rendered');
      assert.ok(mockCtx._textLogs.some(log => log.text === 'Category'), 'Category label should be rendered');
    });
  });

  describe('screen-space label geometry', () => {
    it('places X right, Y up and Z toward the viewer at known world positions', () => {
      const viewMatrix = createLookAtViewMatrix([0, 0, 10], [0, 0, 0], [0, 1, 0]);
      const origin = renderer.projectToScreen([0, 0, 0], viewMatrix, projectionMatrix, 400, 300);
      const x = renderer.projectToScreen([1, 0, 0], viewMatrix, projectionMatrix, 400, 300);
      const y = renderer.projectToScreen([0, 1, 0], viewMatrix, projectionMatrix, 400, 300);
      const z = renderer.projectToScreen([0, 0, 1], viewMatrix, projectionMatrix, 400, 300);
      assert.ok(x.x > origin.x, 'positive X projects right');
      assert.ok(y.y < origin.y, 'positive Y projects up');
      assert.ok(Math.abs(z.x - origin.x) < 1e-6 && Math.abs(z.y - origin.y) < 1e-6, 'Z points out of screen');
      renderer.render({ ctx: mockCtx, width: 400, height: 300, viewMatrix, projectionMatrix }, { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: -1, zMax: 1 });
      assert.deepStrictEqual(renderer.lastLabels.map(label => label.world), [[0, -1, -1], [-1, 0, -1], [0, 0, 1]]);
      assert.ok(renderer.lastLabels.every(label => label.rotation === 0), 'labels are never billboarded or rotated');
    });
  });

  describe('renderTicks', () => {
    it('should render tick labels for X axis', () => {
      const viewMatrix = createLookAtViewMatrix([0, 0, 10], [0, 0, 0], [0, 1, 0]);
      
      const context = {
        ctx: mockCtx,
        width: 400,
        height: 300,
        viewMatrix,
        projectionMatrix
      };

      const xTicks = [
        { value: -5, label: '-5', position: -5 },
        { value: 0, label: '0', position: 0 },
        { value: 5, label: '5', position: 5 }
      ];

      renderer.renderTicks(context, {
        xTicks,
        yTicks: [],
        zTicks: [],
        bounds: { xMin: -5, xMax: 5, yMin: -3, yMax: 3 }
      });

      assert.ok(mockCtx._textLogs.length >= 3, 'Should have rendered at least 3 tick labels');
    });
  });
});