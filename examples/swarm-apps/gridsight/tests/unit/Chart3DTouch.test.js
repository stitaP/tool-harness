// GridSight 3D Chart Touch Interaction Tests (US0052)
// Tests for touch rotate, pinch zoom, two-finger pan functionality

// Set up mocks BEFORE importing the module
global.requestAnimationFrame = (cb) => setTimeout(cb, 16);
global.cancelAnimationFrame = (id) => clearTimeout(id);

// Mock canvas with touch events
const createMockCanvas = () => {
  const canvas = {
    width: 400,
    height: 300,
    style: {},
    parentElement: {
      appendChild: () => {}
    },
    _eventListeners: {},
    _pointerCapture: null,
    getContext(contextType) {
      if (contextType === 'webgl2' || contextType === 'webgl') {
        return {
          VERTEX_SHADER: 0x8B31,
          FRAGMENT_SHADER: 0x8B30,
          COMPILE_STATUS: 0x8B81,
          LINK_STATUS: 0x8B82,
          ARRAY_BUFFER: 0x8892,
          ELEMENT_ARRAY_BUFFER: 0x8893,
          STATIC_DRAW: 0x88E4,
          FLOAT: 0x1406,
          UNSIGNED_SHORT: 0x1403,
          TRIANGLES: 0x0004,
          DEPTH_TEST: 0x0B71,
          LEQUAL: 0x0203,
          CULL_FACE: 0x0B44,
          BACK: 0x0405,
          CCW: 0x0901,
          COLOR_BUFFER_BIT: 0x00004000,
          DEPTH_BUFFER_BIT: 0x00000100,
          createShader: () => ({}),
          shaderSource: () => {},
          compileShader: () => {},
          getShaderParameter: () => true,
          getShaderInfoLog: () => '',
          deleteShader: () => {},
          createProgram: () => ({
            uniforms: new Map(),
            attributes: new Map()
          }),
          attachShader: () => {},
          linkProgram: () => {},
          getProgramParameter: () => true,
          getProgramInfoLog: () => '',
          deleteProgram: () => {},
          useProgram: () => {},
          getUniformLocation: () => ({ location: 0 }),
          uniformMatrix4fv: () => {},
          uniformMatrix3fv: () => {},
          uniform3fv: () => {},
          uniform1f: () => {},
          uniform1i: () => {},
          createBuffer: () => ({}),
          bindBuffer: () => {},
          bufferData: () => {},
          deleteBuffer: () => {},
          getAttribLocation: () => 0,
          enableVertexAttribArray: () => {},
          vertexAttribPointer: () => {},
          drawElements: () => {},
          viewport: () => {},
          clear: () => {},
          clearColor: () => {},
          enable: () => {},
          depthFunc: () => {},
          cullFace: () => {},
          frontFace: () => {}
        };
      }
      if (contextType === '2d') {
        return {
          clearRect: () => {},
          fillRect: () => {},
          strokeRect: () => {},
          fillText: () => {},
          strokeText: () => {},
          font: '',
          fillStyle: '',
          strokeStyle: '',
          textAlign: '',
          textBaseline: '',
          createLinearGradient: () => ({ addColorStop: () => {} }),
          save: () => {},
          restore: () => {},
          remove: () => {}
        };
      }
      return null;
    },
    addEventListener(type, listener) {
      if (!this._eventListeners[type]) this._eventListeners[type] = [];
      this._eventListeners[type].push(listener);
    },
    removeEventListener(type, listener) {
      if (this._eventListeners[type]) {
        const idx = this._eventListeners[type].indexOf(listener);
        if (idx >= 0) this._eventListeners[type].splice(idx, 1);
      }
    },
    setPointerCapture(pointerId) {
      this._pointerCapture = pointerId;
    },
    releasePointerCapture(pointerId) {
      this._pointerCapture = null;
    },
    hasPointerCapture(pointerId) {
      return this._pointerCapture === pointerId;
    },
    remove: () => {}
  };
  return canvas;
};

// Mock document.createElement
global.document = {
  createElement: (tag) => {
    if (tag === 'canvas') {
      return createMockCanvas();
    }
    return { style: {} };
  }
};

// Mock window
global.window = {};

// Helper to create synthetic TouchEvent
function createTouchEvent(touches) {
  return {
    touches: touches.map(t => ({
      identifier: t.id,
      clientX: t.x,
      clientY: t.y,
      target: {}
    })),
    changedTouches: touches.map(t => ({
      identifier: t.id,
      clientX: t.x,
      clientY: t.y,
      target: {}
    })),
    targetTouches: touches.map(t => ({
      identifier: t.id,
      clientX: t.x,
      clientY: t.y,
      target: {}
    })),
    preventDefault: () => {},
    stopPropagation: () => {}
  };
}

// NOW import the modules after setting up mocks
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';

const interactionModule = await import('../../public/js/charts/Chart3DInteraction.js');
const Chart3DInteraction = interactionModule.Chart3DInteraction;

const touchModule = await import('../../public/js/charts/Chart3DTouch.js');
const Chart3DTouch = touchModule.Chart3DTouch;

describe('Chart3DTouch', () => {
  let canvas;
  let interaction;
  let touchHandler;

  before(() => {
    canvas = createMockCanvas();
    interaction = new Chart3DInteraction(canvas, {
      rotateSensitivity: 0.005,
      zoomSensitivity: 0.001,
      panSensitivity: 0.01,
      minDistance: 1,
      maxDistance: 100
    });
    touchHandler = new Chart3DTouch(interaction, {
      rotateSensitivity: 0.005,
      zoomSensitivity: 0.01,
      panSensitivity: 0.01,
      minDistance: 1,
      maxDistance: 100
    });
  });

  after(() => {
    touchHandler.destroy();
    interaction.destroy();
  });

  describe('Initial state', () => {
    it('should initialize with touch-action: none on canvas', () => {
      assert.strictEqual(canvas.style.touchAction, 'none');
    });

    it('should have access to interaction view state', () => {
      const state = interaction.getViewState();
      assert.strictEqual(state.yaw, 0);
      assert.strictEqual(state.pitch, 0);
      assert.strictEqual(state.distance, 10);
      assert.strictEqual(state.panX, 0);
      assert.strictEqual(state.panY, 0);
      assert.strictEqual(state.panZ, 0);
    });
  });

  describe('Single finger rotate', () => {
    it('should rotate yaw on horizontal drag (one finger)', () => {
      const initialYaw = interaction.getViewState().yaw;

      // Simulate one finger drag 100px to the right
      const startEvent = createTouchEvent([{ id: 1, x: 100, y: 100 }]);
      const moveEvent = createTouchEvent([{ id: 1, x: 200, y: 100 }]);
      const endEvent = createTouchEvent([]);

      canvas._eventListeners.touchstart[0](startEvent);
      canvas._eventListeners.touchmove[0](moveEvent);
      canvas._eventListeners.touchend[0](endEvent);

      const finalYaw = interaction.getViewState().yaw;
      // 100px * 0.005 sensitivity = 0.5 radians
      assert.ok(Math.abs(finalYaw - initialYaw - 0.5) < 0.01);
    });

    it('should rotate pitch on vertical drag (one finger)', () => {
      const initialPitch = interaction.getViewState().pitch;

      // Simulate one finger drag 100px down
      const startEvent = createTouchEvent([{ id: 1, x: 100, y: 100 }]);
      const moveEvent = createTouchEvent([{ id: 1, x: 100, y: 200 }]);
      const endEvent = createTouchEvent([]);

      canvas._eventListeners.touchstart[0](startEvent);
      canvas._eventListeners.touchmove[0](moveEvent);
      canvas._eventListeners.touchend[0](endEvent);

      const finalPitch = interaction.getViewState().pitch;
      // 100px * 0.005 sensitivity = 0.5 radians (negative because dy is positive down)
      assert.ok(Math.abs(finalPitch - initialPitch + 0.5) < 0.01);
    });

    it('should clamp pitch to avoid gimbal lock', () => {
      // Drag far down to exceed max pitch
      const startEvent = createTouchEvent([{ id: 1, x: 100, y: 100 }]);
      const moveEvent = createTouchEvent([{ id: 1, x: 100, y: 1000 }]);
      const endEvent = createTouchEvent([]);

      canvas._eventListeners.touchstart[0](startEvent);
      canvas._eventListeners.touchmove[0](moveEvent);
      canvas._eventListeners.touchend[0](endEvent);

      const pitch = interaction.getViewState().pitch;
      // Should be clamped to maxPitch (π/2 - 0.01)
      assert.ok(pitch <= Math.PI / 2 - 0.01);
      assert.ok(pitch >= -Math.PI / 2 + 0.01);
    });

    it('should call preventDefault on touchmove during rotation', () => {
      let preventDefaultCalled = false;
      const startEvent = createTouchEvent([{ id: 1, x: 100, y: 100 }]);
      const moveEvent = createTouchEvent([{ id: 1, x: 200, y: 100 }]);
      moveEvent.preventDefault = () => { preventDefaultCalled = true; };

      canvas._eventListeners.touchstart[0](startEvent);
      canvas._eventListeners.touchmove[0](moveEvent);

      assert.strictEqual(preventDefaultCalled, true);
    });
  });

  describe('Two finger pinch zoom', () => {
    it('should zoom in when pinch distance increases (two touches 50px -> 100px)', () => {
      const initialDistance = interaction.getViewState().distance;

      // Start with two touches 50px apart
      const startEvent = createTouchEvent([
        { id: 1, x: 100, y: 100 },
        { id: 2, x: 150, y: 100 }
      ]);
      // Move to 100px apart (zoom in 2x)
      const moveEvent = createTouchEvent([
        { id: 1, x: 100, y: 100 },
        { id: 2, x: 200, y: 100 }
      ]);
      const endEvent = createTouchEvent([]);

      canvas._eventListeners.touchstart[0](startEvent);
      canvas._eventListeners.touchmove[0](moveEvent);
      canvas._eventListeners.touchend[0](endEvent);

      const finalDistance = interaction.getViewState().distance;
      // Distance should decrease (zoom in) - with zoomSensitivity 0.01, factor = 1 + (2-1)*0.01*100 = 2
      // So distance should be roughly halved
      assert.ok(finalDistance < initialDistance);
      // Allow some tolerance due to sensitivity calculation
      assert.ok(finalDistance < initialDistance * 0.6);
    });

    it('should zoom out when pinch distance decreases', () => {
      const initialDistance = interaction.getViewState().distance;

      // Start with two touches 100px apart
      const startEvent = createTouchEvent([
        { id: 1, x: 100, y: 100 },
        { id: 2, x: 200, y: 100 }
      ]);
      // Move to 50px apart (zoom out)
      const moveEvent = createTouchEvent([
        { id: 1, x: 100, y: 100 },
        { id: 2, x: 150, y: 100 }
      ]);
      const endEvent = createTouchEvent([]);

      canvas._eventListeners.touchstart[0](startEvent);
      canvas._eventListeners.touchmove[0](moveEvent);
      canvas._eventListeners.touchend[0](endEvent);

      const finalDistance = interaction.getViewState().distance;
      // Distance should increase (zoom out)
      assert.ok(finalDistance > initialDistance);
    });

    it('should clamp zoom to min/max distance limits', () => {
      // Zoom in repeatedly to hit min
      for (let i = 0; i < 20; i++) {
        const startEvent = createTouchEvent([
          { id: 1, x: 100, y: 100 },
          { id: 2, x: 150, y: 100 }
        ]);
        const moveEvent = createTouchEvent([
          { id: 1, x: 100, y: 100 },
          { id: 2, x: 200, y: 100 }
        ]);
        const endEvent = createTouchEvent([]);

        canvas._eventListeners.touchstart[0](startEvent);
        canvas._eventListeners.touchmove[0](moveEvent);
        canvas._eventListeners.touchend[0](endEvent);
      }
      let distance = interaction.getViewState().distance;
      assert.ok(distance >= 1); // minDistance

      // Zoom out repeatedly to hit max
      for (let i = 0; i < 20; i++) {
        const startEvent = createTouchEvent([
          { id: 1, x: 100, y: 100 },
          { id: 2, x: 200, y: 100 }
        ]);
        const moveEvent = createTouchEvent([
          { id: 1, x: 100, y: 100 },
          { id: 2, x: 150, y: 100 }
        ]);
        const endEvent = createTouchEvent([]);

        canvas._eventListeners.touchstart[0](startEvent);
        canvas._eventListeners.touchmove[0](moveEvent);
        canvas._eventListeners.touchend[0](endEvent);
      }
      distance = interaction.getViewState().distance;
      assert.ok(distance <= 100); // maxDistance
    });

    it('should call preventDefault on touchmove during pinch', () => {
      let preventDefaultCalled = false;
      const startEvent = createTouchEvent([
        { id: 1, x: 100, y: 100 },
        { id: 2, x: 150, y: 100 }
      ]);
      const moveEvent = createTouchEvent([
        { id: 1, x: 100, y: 100 },
        { id: 2, x: 200, y: 100 }
      ]);
      moveEvent.preventDefault = () => { preventDefaultCalled = true; };

      canvas._eventListeners.touchstart[0](startEvent);
      canvas._eventListeners.touchmove[0](moveEvent);

      assert.strictEqual(preventDefaultCalled, true);
    });
  });

  describe('Two finger pan', () => {
    it('should pan when two fingers move together (centroid delta)', () => {
      const initialPanX = interaction.getViewState().panX;
      const initialPanY = interaction.getViewState().panY;

      // Start with two touches
      const startEvent = createTouchEvent([
        { id: 1, x: 100, y: 100 },
        { id: 2, x: 200, y: 100 }
      ]);
      // Move both fingers 30px right (centroid moves 30px right)
      const moveEvent = createTouchEvent([
        { id: 1, x: 130, y: 100 },
        { id: 2, x: 230, y: 100 }
      ]);
      const endEvent = createTouchEvent([]);

      canvas._eventListeners.touchstart[0](startEvent);
      canvas._eventListeners.touchmove[0](moveEvent);
      canvas._eventListeners.touchend[0](endEvent);

      const finalPanX = interaction.getViewState().panX;
      const finalPanY = interaction.getViewState().panY;

      // Pan should have changed (panX should increase for rightward movement)
      // Note: pan direction depends on camera orientation, but at default yaw=0, right is +X
      assert.ok(finalPanX !== initialPanX || finalPanY !== initialPanY);
    });

    it('should call preventDefault on touchmove during two-finger pan', () => {
      let preventDefaultCalled = false;
      const startEvent = createTouchEvent([
        { id: 1, x: 100, y: 100 },
        { id: 2, x: 200, y: 100 }
      ]);
      const moveEvent = createTouchEvent([
        { id: 1, x: 130, y: 100 },
        { id: 2, x: 230, y: 100 }
      ]);
      moveEvent.preventDefault = () => { preventDefaultCalled = true; };

      canvas._eventListeners.touchstart[0](startEvent);
      canvas._eventListeners.touchmove[0](moveEvent);

      assert.strictEqual(preventDefaultCalled, true);
    });
  });

  describe('Gesture transitions', () => {
    it('should switch from pinch to rotate when going from 2 to 1 touch', () => {
      // Start with two touches (pinch)
      const startEvent = createTouchEvent([
        { id: 1, x: 100, y: 100 },
        { id: 2, x: 200, y: 100 }
      ]);
      canvas._eventListeners.touchstart[0](startEvent);

      // End one touch (touchend for touch 2), keep touch 1
      const endEvent = createTouchEvent([{ id: 1, x: 150, y: 100 }]);
      endEvent.changedTouches = [{ identifier: 2, clientX: 200, clientY: 100, target: {} }];
      canvas._eventListeners.touchend[0](endEvent);

      // Should now be in rotate mode - verify by checking that a subsequent move rotates
      const initialYaw = interaction.getViewState().yaw;
      const rotateMoveEvent = createTouchEvent([{ id: 1, x: 250, y: 100 }]);
      canvas._eventListeners.touchmove[0](rotateMoveEvent);
      const finalYaw = interaction.getViewState().yaw;

      assert.ok(finalYaw !== initialYaw);
    });

    it('should handle touchcancel same as touchend', () => {
      // Reset interaction state first
      interaction.setViewState({ yaw: 0, pitch: 0, distance: 10, panX: 0, panY: 0, panZ: 0 });
      
      const startEvent = createTouchEvent([{ id: 1, x: 100, y: 100 }]);
      const cancelEvent = createTouchEvent([]);

      canvas._eventListeners.touchstart[0](startEvent);
      canvas._eventListeners.touchcancel[0](cancelEvent);

      // Should reset gesture state - touchcancel clears all touches
      // The yaw/pitch should remain at their default (0) since no movement occurred
      const state = interaction.getViewState();
      assert.strictEqual(state.yaw, 0);
      assert.strictEqual(state.pitch, 0);
    });
  });

  describe('Cleanup', () => {
    it('should remove event listeners on destroy', () => {
      const newCanvas = createMockCanvas();
      const newInteraction = new Chart3DInteraction(newCanvas);
      const newTouchHandler = new Chart3DTouch(newInteraction);

      newTouchHandler.destroy();

      // Verify listeners are removed
      assert.strictEqual(newCanvas._eventListeners.touchstart?.length, 0);
      assert.strictEqual(newCanvas._eventListeners.touchmove?.length, 0);
      assert.strictEqual(newCanvas._eventListeners.touchend?.length, 0);
      assert.strictEqual(newCanvas._eventListeners.touchcancel?.length, 0);

      newInteraction.destroy();
    });

    it('should throw if not given Chart3DInteraction instance', () => {
      assert.throws(() => {
        new Chart3DTouch({});
      }, /Chart3DTouch requires a Chart3DInteraction instance/);
    });
  });
});