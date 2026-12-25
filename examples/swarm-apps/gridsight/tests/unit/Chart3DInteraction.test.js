// GridSight 3D Chart Interaction Tests (US0051)
// Tests for mouse rotate, zoom, pan functionality

// Set up mocks BEFORE importing the module
global.requestAnimationFrame = (cb) => setTimeout(cb, 16);
global.cancelAnimationFrame = (id) => clearTimeout(id);

// Mock canvas with pointer events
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

// NOW import the module after setting up mocks
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';

const interactionModule = await import('../../public/js/charts/Chart3DInteraction.js');
const Chart3DInteraction = interactionModule.Chart3DInteraction;

describe('Chart3DInteraction', () => {
  let canvas;
  let interaction;

  before(() => {
    canvas = createMockCanvas();
    interaction = new Chart3DInteraction(canvas, {
      rotateSensitivity: 0.005,
      zoomSensitivity: 0.001,
      panSensitivity: 0.01,
      minDistance: 1,
      maxDistance: 100
    });
  });

  after(() => {
    interaction.destroy();
  });

  describe('Initial state', () => {
    it('should initialize with default camera state', () => {
      const state = interaction.getViewState();
      assert.strictEqual(state.yaw, 0);
      assert.strictEqual(state.pitch, 0);
      assert.strictEqual(state.distance, 10);
      assert.strictEqual(state.panX, 0);
      assert.strictEqual(state.panY, 0);
      assert.strictEqual(state.panZ, 0);
    });

    it('should return a valid view matrix', () => {
      const matrix = interaction.getViewMatrix();
      assert.ok(matrix instanceof Float32Array);
      assert.strictEqual(matrix.length, 16);
    });

    it('should have identity-like view matrix at default state', () => {
      const matrix = interaction.getViewMatrix();
      // At yaw=0, pitch=0, distance=10, looking at origin from (0,0,10)
      // The view matrix should be a lookAt from (0,0,10) to (0,0,0) with up (0,1,0)
      // This gives a matrix that transforms world to view space
      assert.ok(matrix[15] === 1); // Bottom-right should be 1
    });
  });

  describe('Left drag rotation', () => {
    it('should rotate yaw on horizontal drag', () => {
      const initialYaw = interaction.getViewState().yaw;
      
      // Simulate left mouse drag 100px to the right
      const downEvent = { button: 0, clientX: 100, clientY: 100, pointerId: 1, preventDefault: () => {} };
      const moveEvent = { button: 0, clientX: 200, clientY: 100, pointerId: 1, preventDefault: () => {} };
      const upEvent = { button: 0, clientX: 200, clientY: 100, pointerId: 1, preventDefault: () => {} };

      canvas._eventListeners.pointerdown[0](downEvent);
      canvas._eventListeners.pointermove[0](moveEvent);
      canvas._eventListeners.pointerup[0](upEvent);

      const finalYaw = interaction.getViewState().yaw;
      // 100px * 0.005 sensitivity = 0.5 radians ≈ 28.6 degrees
      // Allow some tolerance
      assert.ok(Math.abs(finalYaw - initialYaw - 0.5) < 0.01);
    });

    it('should rotate pitch on vertical drag', () => {
      const initialPitch = interaction.getViewState().pitch;
      
      // Simulate left mouse drag 100px down
      const downEvent = { button: 0, clientX: 100, clientY: 100, pointerId: 2, preventDefault: () => {} };
      const moveEvent = { button: 0, clientX: 100, clientY: 200, pointerId: 2, preventDefault: () => {} };
      const upEvent = { button: 0, clientX: 100, clientY: 200, pointerId: 2, preventDefault: () => {} };

      canvas._eventListeners.pointerdown[0](downEvent);
      canvas._eventListeners.pointermove[0](moveEvent);
      canvas._eventListeners.pointerup[0](upEvent);

      const finalPitch = interaction.getViewState().pitch;
      // 100px * 0.005 sensitivity = 0.5 radians (negative because dy is positive down)
      assert.ok(Math.abs(finalPitch - initialPitch + 0.5) < 0.01);
    });

    it('should clamp pitch to avoid gimbal lock', () => {
      // Drag far down to exceed max pitch
      const downEvent = { button: 0, clientX: 100, clientY: 100, pointerId: 3, preventDefault: () => {} };
      const moveEvent = { button: 0, clientX: 100, clientY: 1000, pointerId: 3, preventDefault: () => {} };
      const upEvent = { button: 0, clientX: 100, clientY: 1000, pointerId: 3, preventDefault: () => {} };

      canvas._eventListeners.pointerdown[0](downEvent);
      canvas._eventListeners.pointermove[0](moveEvent);
      canvas._eventListeners.pointerup[0](upEvent);

      const pitch = interaction.getViewState().pitch;
      // Should be clamped to maxPitch (π/2 - 0.01)
      assert.ok(pitch <= Math.PI / 2 - 0.01);
      assert.ok(pitch >= -Math.PI / 2 + 0.01);
    });
  });

  describe('Wheel zoom', () => {
    it('should zoom in on negative delta (wheel up)', () => {
      const initialDistance = interaction.getViewState().distance;
      
      // Simulate wheel up (zoom in)
      const wheelEvent = { deltaY: -100, preventDefault: () => {} };
      canvas._eventListeners.wheel[0](wheelEvent);

      const finalDistance = interaction.getViewState().distance;
      // deltaY < 0 means zoom in (distance decreases by factor 0.9)
      assert.ok(finalDistance < initialDistance);
      assert.ok(Math.abs(finalDistance - initialDistance * 0.9) < 0.01);
    });

    it('should zoom out on positive delta (wheel down)', () => {
      const initialDistance = interaction.getViewState().distance;
      
      // Simulate wheel down (zoom out)
      const wheelEvent = { deltaY: 100, preventDefault: () => {} };
      canvas._eventListeners.wheel[0](wheelEvent);

      const finalDistance = interaction.getViewState().distance;
      // deltaY > 0 means zoom out (distance increases by factor 1.1)
      assert.ok(finalDistance > initialDistance);
      assert.ok(Math.abs(finalDistance - initialDistance * 1.1) < 0.01);
    });

    it('should clamp distance to min/max limits', () => {
      // Zoom in repeatedly to hit min
      for (let i = 0; i < 50; i++) {
        canvas._eventListeners.wheel[0]({ deltaY: -100, preventDefault: () => {} });
      }
      let distance = interaction.getViewState().distance;
      assert.ok(distance >= 1); // minDistance

      // Zoom out repeatedly to hit max
      for (let i = 0; i < 50; i++) {
        canvas._eventListeners.wheel[0]({ deltaY: 100, preventDefault: () => {} });
      }
      distance = interaction.getViewState().distance;
      assert.ok(distance <= 100); // maxDistance
    });
  });

  describe('Right drag pan', () => {
    it('should pan target on right drag', () => {
      const initialState = interaction.getViewState();
      
      // Simulate right mouse drag 50px down
      const downEvent = { button: 2, clientX: 100, clientY: 100, pointerId: 4, preventDefault: () => {} };
      const moveEvent = { button: 2, clientX: 100, clientY: 150, pointerId: 4, preventDefault: () => {} };
      const upEvent = { button: 2, clientX: 100, clientY: 150, pointerId: 4, preventDefault: () => {} };

      canvas._eventListeners.pointerdown[0](downEvent);
      canvas._eventListeners.pointermove[0](moveEvent);
      canvas._eventListeners.pointerup[0](upEvent);

      const finalState = interaction.getViewState();
      // Pan should change panX/panY/panZ
      // 50px * 0.01 sensitivity * (distance/10) = 50 * 0.01 * 1 = 0.5 world units
      assert.ok(finalState.panY !== initialState.panY);
    });

    it('should pan in world space based on camera orientation', () => {
      // First rotate camera 90 degrees yaw
      interaction.setViewState({ yaw: Math.PI / 2, pitch: 0, distance: 10, panX: 0, panY: 0, panZ: 0 });
      
      const initialState = interaction.getViewState();
      
      // Drag right (positive X) - should pan along camera's right vector
      const downEvent = { button: 2, clientX: 100, clientY: 100, pointerId: 5, preventDefault: () => {} };
      const moveEvent = { button: 2, clientX: 200, clientY: 100, pointerId: 5, preventDefault: () => {} };
      const upEvent = { button: 2, clientX: 200, clientY: 100, pointerId: 5, preventDefault: () => {} };

      canvas._eventListeners.pointerdown[0](downEvent);
      canvas._eventListeners.pointermove[0](moveEvent);
      canvas._eventListeners.pointerup[0](upEvent);

      const finalState = interaction.getViewState();
      // At yaw=90°, camera right vector is (0,0,-1) so panX should affect panZ
      assert.ok(finalState.panZ !== initialState.panZ);
    });
  });

  describe('View state serialization', () => {
    it('should serialize camera state to JSON', () => {
      interaction.setViewState({ yaw: 1.0, pitch: 0.5, distance: 15, panX: 2, panY: 3, panZ: 4 });
      const json = interaction.toJSON();
      const parsed = JSON.parse(json);
      
      assert.strictEqual(parsed.yaw, 1.0);
      assert.strictEqual(parsed.pitch, 0.5);
      assert.strictEqual(parsed.distance, 15);
      assert.strictEqual(parsed.panX, 2);
      assert.strictEqual(parsed.panY, 3);
      assert.strictEqual(parsed.panZ, 4);
    });

    it('should restore camera state from JSON', () => {
      const json = JSON.stringify({ yaw: 2.0, pitch: -0.3, distance: 20, panX: 5, panY: -1, panZ: 3 });
      interaction.fromJSON(json);
      
      const state = interaction.getViewState();
      assert.strictEqual(state.yaw, 2.0);
      assert.strictEqual(state.pitch, -0.3);
      assert.strictEqual(state.distance, 20);
      assert.strictEqual(state.panX, 5);
      assert.strictEqual(state.panY, -1);
      assert.strictEqual(state.panZ, 3);
    });

    it('should produce identical view matrix after serialize/restore', () => {
      // Set a specific state
      interaction.setViewState({ yaw: 0.7, pitch: 0.3, distance: 12, panX: 1, panY: 2, panZ: -1 });
      const matrixBefore = interaction.getViewMatrix();
      
      // Serialize and restore
      const json = interaction.toJSON();
      interaction.fromJSON(json);
      const matrixAfter = interaction.getViewMatrix();
      
      // Matrices should be identical
      for (let i = 0; i < 16; i++) {
        assert.ok(Math.abs(matrixBefore[i] - matrixAfter[i]) < 1e-6);
      }
    });
  });

  describe('View matrix correctness', () => {
    it('should match lookAt at yaw=0, pitch=0, distance=10', () => {
      interaction.setViewState({ yaw: 0, pitch: 0, distance: 10, panX: 0, panY: 0, panZ: 0 });
      const matrix = interaction.getViewMatrix();
      
      // At yaw=0, pitch=0, distance=10:
      // Eye = (0, 0, 10), Center = (0, 0, 0), Up = (0, 1, 0)
      // f = normalize(center - eye) = (0, 0, -1)
      // s = cross(f, up) = (1, 0, 0)
      // u = cross(s, f) = (0, 1, 0)
      // View matrix (column-major):
      // [ s.x  u.x  -f.x  0 ]   [ 1   0   0   0 ]
      // [ s.y  u.y  -f.y  0 ] = [ 0   1   0   0 ]
      // [ s.z  u.z  -f.z  0 ]   [ 0   0   1   0 ]
      // [ -s·e -u·e  f·e  1 ]   [ 0   0  -10  1 ]
      // Where -f = (0, 0, 1), f·eye = (0,0,-1)·(0,0,10) = -10
      
      assert.ok(Math.abs(matrix[0] - 1) < 1e-6);   // Right X (s.x)
      assert.ok(Math.abs(matrix[1] - 0) < 1e-6);   // Right Y (s.y)
      assert.ok(Math.abs(matrix[2] - 0) < 1e-6);   // Right Z (s.z)
      assert.ok(Math.abs(matrix[3] - 0) < 1e-6);   // Right W
      
      assert.ok(Math.abs(matrix[4] - 0) < 1e-6);   // Up X (u.x)
      assert.ok(Math.abs(matrix[5] - 1) < 1e-6);   // Up Y (u.y)
      assert.ok(Math.abs(matrix[6] - 0) < 1e-6);   // Up Z (u.z)
      assert.ok(Math.abs(matrix[7] - 0) < 1e-6);   // Up W
      
      assert.ok(Math.abs(matrix[8] - 0) < 1e-6);   // Forward X (-f.x)
      assert.ok(Math.abs(matrix[9] - 0) < 1e-6);   // Forward Y (-f.y)
      assert.ok(Math.abs(matrix[10] - 1) < 1e-6);  // Forward Z (-f.z = 1)
      assert.ok(Math.abs(matrix[11] - 0) < 1e-6);  // Forward W
      
      assert.ok(Math.abs(matrix[12] - 0) < 1e-6);  // Translation X (-s·eye)
      assert.ok(Math.abs(matrix[13] - 0) < 1e-6);  // Translation Y (-u·eye)
      assert.ok(Math.abs(matrix[14] - (-10)) < 1e-6); // Translation Z (f·eye = -10)
      assert.ok(Math.abs(matrix[15] - 1) < 1e-6);  // Translation W
    });

    it('should rotate correctly at yaw=90°, pitch=0', () => {
      interaction.setViewState({ yaw: Math.PI / 2, pitch: 0, distance: 10, panX: 0, panY: 0, panZ: 0 });
      const matrix = interaction.getViewMatrix();
      
      // At yaw=90°, pitch=0, distance=10:
      // Eye = (10, 0, 0), Center = (0, 0, 0), Up = (0, 1, 0)
      // f = normalize(center - eye) = (-1, 0, 0)
      // s = cross(f, up) = (0, 0, -1)
      // u = cross(s, f) = (0, 1, 0)
      // View matrix (column-major):
      // [ s.x  u.x  -f.x  0 ]   [ 0   0   1   0 ]
      // [ s.y  u.y  -f.y  0 ] = [ 0   1   0   0 ]
      // [ s.z  u.z  -f.z  0 ]   [ -1  0   0   0 ]
      // [ -s·e -u·e  f·e  1 ]   [ 0   0  -10  1 ]
      // Where f·eye = (-1,0,0)·(10,0,0) = -10
      
      assert.ok(Math.abs(matrix[0] - 0) < 1e-6);   // s.x
      assert.ok(Math.abs(matrix[1] - 0) < 1e-6);   // s.y
      assert.ok(Math.abs(matrix[2] - 1) < 1e-6);   // -f.x = 1
      
      assert.ok(Math.abs(matrix[4] - 0) < 1e-6);   // u.x
      assert.ok(Math.abs(matrix[5] - 1) < 1e-6);   // u.y
      assert.ok(Math.abs(matrix[6] - 0) < 1e-6);   // u.z
      
      assert.ok(Math.abs(matrix[8] - (-1)) < 1e-6); // s.z = -1
      assert.ok(Math.abs(matrix[9] - 0) < 1e-6);   // u.z = 0
      assert.ok(Math.abs(matrix[10] - 0) < 1e-6);  // -f.z = 0
      
      assert.ok(Math.abs(matrix[12] - 0) < 1e-6);  // Translation X (-s·eye)
      assert.ok(Math.abs(matrix[13] - 0) < 1e-6);  // Translation Y (-u·eye)
      assert.ok(Math.abs(matrix[14] - (-10)) < 1e-6); // Translation Z (f·eye = -10)
    });

    it('should handle pitch rotation correctly', () => {
      interaction.setViewState({ yaw: 0, pitch: Math.PI / 4, distance: 10, panX: 0, panY: 0, panZ: 0 });
      const matrix = interaction.getViewMatrix();
      
      // At yaw=0, pitch=45°, distance=10:
      // Eye = (0, 10*sin(45°), 10*cos(45°)) = (0, 7.07, 7.07)
      // Forward = (0, -sin(45°), -cos(45°)) = (0, -0.707, -0.707)
      // Right = (1, 0, 0)
      // Up = cross(forward, right) = (0, 0.707, -0.707)
      
      assert.ok(Math.abs(matrix[0] - 1) < 1e-6);   // Right X
      assert.ok(Math.abs(matrix[4] - 0) < 1e-6);   // Up X
      assert.ok(Math.abs(matrix[8] - 0) < 1e-6);   // Forward X
    });
  });

  describe('setViewState', () => {
    it('should update individual properties', () => {
      interaction.setViewState({ yaw: 1.5 });
      assert.strictEqual(interaction.getViewState().yaw, 1.5);
      
      interaction.setViewState({ pitch: -0.5 });
      assert.strictEqual(interaction.getViewState().pitch, -0.5);
      
      interaction.setViewState({ distance: 25 });
      assert.strictEqual(interaction.getViewState().distance, 25);
    });

    it('should clamp pitch on setViewState', () => {
      interaction.setViewState({ pitch: 2.0 }); // Exceeds maxPitch
      const pitch = interaction.getViewState().pitch;
      assert.ok(pitch <= Math.PI / 2 - 0.01);
    });

    it('should clamp distance on setViewState', () => {
      interaction.setViewState({ distance: 200 }); // Exceeds maxDistance
      const distance = interaction.getViewState().distance;
      assert.ok(distance <= 100);
      
      interaction.setViewState({ distance: 0.1 }); // Below minDistance
      const distance2 = interaction.getViewState().distance;
      assert.ok(distance2 >= 1);
    });
  });

  describe('Pointer capture', () => {
    it('should set pointer capture on pointer down', () => {
      const downEvent = { button: 0, clientX: 100, clientY: 100, pointerId: 10, preventDefault: () => {} };
      canvas._eventListeners.pointerdown[0](downEvent);
      
      assert.ok(canvas.hasPointerCapture(10));
    });

    it('should release pointer capture on pointer up', () => {
      const downEvent = { button: 0, clientX: 100, clientY: 100, pointerId: 11, preventDefault: () => {} };
      const upEvent = { button: 0, clientX: 100, clientY: 100, pointerId: 11, preventDefault: () => {} };
      
      canvas._eventListeners.pointerdown[0](downEvent);
      canvas._eventListeners.pointerup[0](upEvent);
      
      assert.ok(!canvas.hasPointerCapture(11));
    });

    it('should ignore pointer move without capture', () => {
      const moveEvent = { button: 0, clientX: 200, clientY: 100, pointerId: 99, preventDefault: () => {} };
      const initialYaw = interaction.getViewState().yaw;
      
      canvas._eventListeners.pointermove[0](moveEvent);
      
      const finalYaw = interaction.getViewState().yaw;
      assert.strictEqual(finalYaw, initialYaw);
    });
  });

  describe('Context menu prevention', () => {
    it('should prevent context menu on right click', () => {
      let prevented = false;
      const contextEvent = { 
        button: 2, 
        clientX: 100, 
        clientY: 100, 
        preventDefault: () => { prevented = true; } 
      };
      
      canvas._eventListeners.contextmenu[0](contextEvent);
      
      assert.ok(prevented);
    });
  });

  describe('Destroy', () => {
    it('should remove event listeners on destroy', () => {
      const newCanvas = createMockCanvas();
      const newInteraction = new Chart3DInteraction(newCanvas);
      
      // Verify listeners were added
      assert.ok(newCanvas._eventListeners.pointerdown.length > 0);
      assert.ok(newCanvas._eventListeners.pointermove.length > 0);
      assert.ok(newCanvas._eventListeners.pointerup.length > 0);
      assert.ok(newCanvas._eventListeners.wheel.length > 0);
      assert.ok(newCanvas._eventListeners.contextmenu.length > 0);
      
      newInteraction.destroy();
      
      // After destroy, event listener arrays should be empty
      assert.strictEqual(newCanvas._eventListeners.pointerdown.length, 0);
      assert.strictEqual(newCanvas._eventListeners.pointermove.length, 0);
      assert.strictEqual(newCanvas._eventListeners.pointerup.length, 0);
      assert.strictEqual(newCanvas._eventListeners.wheel.length, 0);
      assert.strictEqual(newCanvas._eventListeners.contextmenu.length, 0);
      
      // Should not have started dragging
      assert.strictEqual(newInteraction.isDragging, false);
    });
  });
});