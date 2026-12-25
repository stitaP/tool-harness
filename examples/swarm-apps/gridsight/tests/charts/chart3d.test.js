// GridSight 3D Chart Tests (US0034)
// Tests for WebGL context creation, shader compilation, and surface rendering

// Set up mocks BEFORE importing the module
global.requestAnimationFrame = (cb) => setTimeout(cb, 16);
global.cancelAnimationFrame = (id) => clearTimeout(id);
global.ResizeObserver = class ResizeObserver { observe() {} disconnect() {} };

// Simple mock WebGL2 context
const mockGL = {
  // Constants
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
  
  // State
  shaders: new Map(),
  programs: new Map(),
  buffers: new Map(),
  currentProgram: null,
  boundArrayBuffer: null,
  boundElementArrayBuffer: null,
  enabledAttributes: new Set(),
  viewportWidth: 0,
  viewportHeight: 0,
  clearColor: [0, 0, 0, 1],
  
  // Shader methods
  createShader(type) {
    const id = { type, source: '', compiled: false, error: '' };
    this.shaders.set(id, id);
    return id;
  },
  
  shaderSource(shader, source) {
    shader.source = source;
  },
  
  compileShader(shader) {
    const hasMain = shader.source.includes('main()');
    const hasOutput = shader.type === this.VERTEX_SHADER
      ? shader.source.includes('gl_Position')
      : shader.source.includes('gl_FragColor') || shader.source.includes('out vec4');
    shader.compiled = hasMain && hasOutput;
    shader.error = shader.compiled ? '' : 'Invalid shader source';
  },
  
  getShaderParameter(shader, pname) {
    if (pname === this.COMPILE_STATUS) return shader.compiled;
    return false;
  },
  
  getShaderInfoLog(shader) {
    return shader.error;
  },
  
  deleteShader(shader) {
    this.shaders.delete(shader);
  },
  
  // Program methods
  createProgram() {
    const id = { shaders: [], linked: false, error: '', uniforms: new Map(), attributes: new Map() };
    this.programs.set(id, id);
    return id;
  },
  
  attachShader(program, shader) {
    program.shaders.push(shader);
  },
  
  linkProgram(program) {
    const hasVertex = program.shaders.some(s => s.type === this.VERTEX_SHADER && s.compiled);
    const hasFragment = program.shaders.some(s => s.type === this.FRAGMENT_SHADER && s.compiled);
    if (hasVertex && hasFragment) {
      program.linked = true;
      program.uniforms.set('uModelViewProjection', { location: 0 });
      program.uniforms.set('uModelView', { location: 1 });
      program.uniforms.set('uNormalMatrix', { location: 2 });
      program.uniforms.set('uLightDirection', { location: 3 });
      program.uniforms.set('uMinValue', { location: 4 });
      program.uniforms.set('uMaxValue', { location: 5 });
      program.uniforms.set('uColorMin', { location: 6 });
      program.uniforms.set('uColorMax', { location: 7 });
      program.uniforms.set('uUseLighting', { location: 8 });
      program.attributes.set('aPosition', { location: 0 });
      program.attributes.set('aNormal', { location: 1 });
      program.attributes.set('aValue', { location: 2 });
    } else {
      program.linked = false;
      program.error = 'Missing or invalid shaders';
    }
  },
  
  getProgramParameter(program, pname) {
    if (pname === this.LINK_STATUS) return program.linked;
    return false;
  },
  
  getProgramInfoLog(program) {
    return program.error;
  },
  
  deleteProgram(program) {
    this.programs.delete(program);
  },
  
  useProgram(program) {
    this.currentProgram = program;
  },
  
  // Uniform methods
  getUniformLocation(program, name) {
    return program.uniforms.get(name) || { location: -1 };
  },
  
  uniformMatrix4fv(location, transpose, value) {
    if (this.currentProgram) {
      this.currentProgram.lastUniformMatrix4fv = { location, value };
    }
  },
  
  uniformMatrix3fv(location, transpose, value) {
    if (this.currentProgram) {
      this.currentProgram.lastUniformMatrix3fv = { location, value };
    }
  },
  
  uniform3fv(location, value) {
    if (this.currentProgram) {
      this.currentProgram.lastUniform3fv = { location, value };
    }
  },
  
  uniform1f(location, value) {
    if (this.currentProgram) {
      this.currentProgram.lastUniform1f = { location, value };
    }
  },
  
  uniform1i(location, value) {
    if (this.currentProgram) {
      this.currentProgram.lastUniform1i = { location, value };
    }
  },
  
  // Buffer methods
  createBuffer() {
    const id = { data: null, target: null };
    this.buffers.set(id, id);
    return id;
  },
  
  bindBuffer(target, buffer) {
    if (target === this.ARRAY_BUFFER) this.boundArrayBuffer = buffer;
    if (target === this.ELEMENT_ARRAY_BUFFER) this.boundElementArrayBuffer = buffer;
    if (buffer) buffer.target = target;
  },
  
  bufferData(target, data, usage) {
    if (target === this.ARRAY_BUFFER && this.boundArrayBuffer) {
      this.boundArrayBuffer.data = data;
    }
    if (target === this.ELEMENT_ARRAY_BUFFER && this.boundElementArrayBuffer) {
      this.boundElementArrayBuffer.data = data;
    }
  },
  
  deleteBuffer(buffer) {
    this.buffers.delete(buffer);
  },
  
  // Attribute methods
  getAttribLocation(program, name) {
    const attr = program.attributes.get(name);
    return attr ? attr.location : -1;
  },
  
  enableVertexAttribArray(location) {
    this.enabledAttributes.add(location);
  },
  
  vertexAttribPointer(location, size, type, normalized, stride, offset) {
    if (this.currentProgram) {
      this.currentProgram.lastVertexAttribPointer = { location, size, type, stride, offset };
    }
  },
  
  // Draw methods
  drawElements(mode, count, type, offset) {
    this.lastDrawCall = { mode, count, type, offset };
  },
  
  // Viewport and clear
  viewport(x, y, width, height) {
    this.viewportWidth = width;
    this.viewportHeight = height;
  },
  
  clear(mask) {
    this.lastClearMask = mask;
  },
  
  clearColor(r, g, b, a) {
    this.clearColor = [r, g, b, a];
  },
  
  enable(cap) {
    this.enabledCaps = this.enabledCaps || new Set();
    this.enabledCaps.add(cap);
  },
  
  depthFunc(func) {
    this.depthFunc = func;
  },
  
  cullFace(mode) {
    this.cullFaceMode = mode;
  },
  
  frontFace(mode) {
    this.frontFaceMode = mode;
  }
};

    // Mock canvas with event listeners
const createMockCanvas = () => {
  const canvas = {
    width: 400,
    height: 300,
    style: {},
    parentElement: {
      appendChild: () => {}
    },
    _eventListeners: {},
    getContext(contextType) {
      if (contextType === 'webgl2' || contextType === 'webgl') {
        return mockGL;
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

// Mock fetch for shader loading
global.fetch = (url) => {
  if (url.includes('chart3d-vertex.glsl')) {
    return Promise.resolve({
      ok: true,
      text: () => Promise.resolve(`#version 300 es
precision highp float;
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute float aValue;
uniform mat4 uModelViewProjection;
uniform mat4 uModelView;
uniform mat3 uNormalMatrix;
uniform vec3 uLightDirection;
uniform float uMinValue;
uniform float uMaxValue;
varying vec3 vNormal;
varying vec3 vPosition;
varying float vValue;
varying float vIntensity;
void main() {
  vec4 mvPosition = uModelView * vec4(aPosition, 1.0);
  gl_Position = uModelViewProjection * vec4(aPosition, 1.0);
  vPosition = mvPosition.xyz;
  vNormal = normalize(uNormalMatrix * aNormal);
  vValue = aValue;
  float diffuse = max(dot(vNormal, normalize(uLightDirection)), 0.0);
  vIntensity = 0.3 + 0.7 * diffuse;
}`)
    });
  }
  if (url.includes('chart3d-fragment.glsl')) {
    return Promise.resolve({
      ok: true,
      text: () => Promise.resolve(`#version 300 es
precision mediump float;
uniform vec3 uColorMin;
uniform vec3 uColorMax;
uniform float uMinValue;
uniform float uMaxValue;
uniform bool uUseLighting;
varying vec3 vNormal;
varying vec3 vPosition;
varying float vValue;
varying float vIntensity;
vec3 valueToColor(float value, float minVal, float maxVal, vec3 colorMin, vec3 colorMax) {
  float t = (value - minVal) / (maxVal - minVal);
  t = clamp(t, 0.0, 1.0);
  return mix(colorMin, colorMax, t);
}
void main() {
  vec3 color = valueToColor(vValue, uMinValue, uMaxValue, uColorMin, uColorMax);
  if (uUseLighting) {
    color *= vIntensity;
  }
  gl_FragColor = vec4(color, 1.0);
}`)
    });
  }
  return Promise.resolve({ ok: false });
};

// NOW import the module after setting up mocks
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';

const chart3dModule = await import('../../public/charts/chart3d.js');
const Chart3DRenderer = chart3dModule.Chart3DRenderer;

describe('Chart3DRenderer', { timeout: 5000 }, () => {
  let canvas;
  let renderer;
  
  before(() => {
    // Reset mock state
    mockGL.shaders.clear();
    mockGL.programs.clear();
    mockGL.buffers.clear();
    mockGL.currentProgram = null;
    mockGL.boundArrayBuffer = null;
    mockGL.boundElementArrayBuffer = null;
    mockGL.enabledAttributes.clear();
    mockGL.viewportWidth = 0;
    mockGL.viewportHeight = 0;
    mockGL.lastDrawCall = null;
    mockGL.lastClearMask = 0;
    
    canvas = createMockCanvas();
  });
  
  after(() => {
    if (renderer) {
      renderer.destroy();
    }
  });
  
  it('should create WebGL2 context', { timeout: 2000 }, () => {
    renderer = new Chart3DRenderer(canvas);
    assert.ok(renderer.gl, 'WebGL2 context should be created');
    assert.strictEqual(renderer.gl.viewportWidth, 0, 'Viewport not set yet');
  });
  
  it('should compile vertex and fragment shaders', { timeout: 3000 }, async () => {
    await new Promise(resolve => setTimeout(resolve, 100));
    
    assert.ok(renderer.program, 'Program should be created');
    assert.ok(renderer.program.linked, 'Program should be linked');
    
    const vertexShader = renderer.program.shaders.find(s => s.type === mockGL.VERTEX_SHADER);
    const fragmentShader = renderer.program.shaders.find(s => s.type === mockGL.FRAGMENT_SHADER);
    
    assert.ok(vertexShader, 'Vertex shader should be attached');
    assert.ok(fragmentShader, 'Fragment shader should be attached');
    assert.ok(vertexShader.compiled, 'Vertex shader should compile');
    assert.ok(fragmentShader.compiled, 'Fragment shader should compile');
  });
  
  it('should create buffers for surface data', { timeout: 2000 }, () => {
    const testData = {
      x: [0, 1, 2],
      y: [0, 1, 2],
      z: [[0, 1, 2], [1, 2, 3], [2, 3, 4]],
      seriesName: 'Test Surface'
    };
    
    renderer.setData(testData, 'surface');
    
    assert.ok(renderer.buffers, 'Buffers should be created');
    assert.ok(renderer.buffers.position, 'Position buffer should exist');
    assert.ok(renderer.buffers.normal, 'Normal buffer should exist');
    assert.ok(renderer.buffers.value, 'Value buffer should exist');
    assert.ok(renderer.buffers.index, 'Index buffer should exist');
    assert.ok(renderer.indexCount > 0, 'Index count should be positive');
    assert.strictEqual(renderer.indexCount, 24, 'Should have 24 indices for 3x3 grid');
  });
  
  it('should render surface without GL errors', { timeout: 2000 }, () => {
    const testData = {
      x: [0, 1, 2, 3, 4],
      y: [0, 1, 2, 3, 4],
      z: [
        [0, 1, 2, 3, 4],
        [1, 2, 3, 4, 5],
        [2, 3, 4, 5, 6],
        [3, 4, 5, 6, 7],
        [4, 5, 6, 7, 8]
      ]
    };
    
    renderer.setData(testData, 'surface');
    renderer.render();
    
    assert.ok(mockGL.lastDrawCall, 'Draw call should be made');
    assert.strictEqual(mockGL.lastDrawCall.mode, mockGL.TRIANGLES, 'Should draw triangles');
    assert.ok(mockGL.lastDrawCall.count > 0, 'Should draw some triangles');
    assert.ok(mockGL.lastClearMask & mockGL.COLOR_BUFFER_BIT, 'Color buffer should be cleared');
    assert.ok(mockGL.lastClearMask & mockGL.DEPTH_BUFFER_BIT, 'Depth buffer should be cleared');
  });
  
  it('should handle 20x20 grid (722 triangles)', { timeout: 2000 }, () => {
    const size = 20;
    const x = Array.from({ length: size }, (_, i) => i);
    const y = Array.from({ length: size }, (_, i) => i);
    const z = Array.from({ length: size }, (_, j) => 
      Array.from({ length: size }, (_, i) => Math.sin(i * 0.5) * Math.cos(j * 0.5))
    );
    
    const testData = { x, y, z, seriesName: '20x20 Grid' };
    renderer.setData(testData, 'surface');
    
    const expectedTriangles = (size - 1) * (size - 1) * 2;
    const expectedIndices = expectedTriangles * 3;
    
    assert.strictEqual(renderer.indexCount, expectedIndices, `Should have ${expectedIndices} indices for ${size}x${size} grid`);
    
    renderer.render();
    assert.ok(mockGL.lastDrawCall, 'Draw call should be made');
    assert.strictEqual(mockGL.lastDrawCall.count, expectedIndices, 'Should draw all triangles');
  });
  
  it('should update view matrix on rotate', { timeout: 2000 }, () => {
    renderer.setView(-0.5, 1.0, 1.0, 0, 0);
    const view = renderer.getView();
    
    assert.strictEqual(view.rotateY, 1.0, 'RotateY should be updated');
    assert.strictEqual(view.rotateX, -0.5, 'RotateX should remain');
    
    renderer.render();
    assert.ok(mockGL.lastDrawCall, 'Should render after view change');
  });
  
  it('should update view matrix on zoom', { timeout: 2000 }, () => {
    renderer.setView(0, 0, 2.0, 0, 0);
    const view = renderer.getView();
    
    assert.strictEqual(view.zoom, 2.0, 'Zoom should be 2.0');
    
    renderer.render();
    assert.ok(mockGL.lastDrawCall, 'Should render after zoom');
  });
  
  it('should update view matrix on pan', { timeout: 2000 }, () => {
    renderer.setView(0, 0, 1.0, 1.0, -0.5);
    const view = renderer.getView();
    
    assert.strictEqual(view.panX, 1.0, 'PanX should be updated');
    assert.strictEqual(view.panY, -0.5, 'PanY should be updated');
    
    renderer.render();
    assert.ok(mockGL.lastDrawCall, 'Should render after pan');
  });
  
  it('should handle mouse drag for rotation', { timeout: 2000 }, () => {
    const initialRotateY = renderer.view.rotateY;
    
    renderer.onMouseDown({ clientX: 100, clientY: 100, preventDefault: () => {}, shiftKey: false });
    renderer.onMouseMove({ clientX: 150, clientY: 100, preventDefault: () => {} });
    renderer.onMouseUp({ preventDefault: () => {} });
    
    assert.ok(renderer.view.rotateY !== initialRotateY, 'Rotation should change on drag');
  });
  
  it('should handle wheel for zoom', { timeout: 2000 }, () => {
    const initialZoom = renderer.view.zoom;
    
    renderer.onWheel({ deltaY: -100, preventDefault: () => {} });
    assert.ok(renderer.view.zoom > initialZoom, 'Zoom should increase on wheel up');
    
    renderer.onWheel({ deltaY: 100, preventDefault: () => {} });
    assert.ok(renderer.view.zoom < 2.0, 'Zoom should decrease on wheel down');
  });
  
  it('should handle shift+drag for pan', { timeout: 2000 }, () => {
    const initialPanX = renderer.view.panX;
    const initialPanY = renderer.view.panY;
    
    renderer.onMouseDown({ clientX: 100, clientY: 100, preventDefault: () => {}, shiftKey: true });
    renderer.onMouseMove({ clientX: 150, clientY: 120, preventDefault: () => {} });
    renderer.onMouseUp({ preventDefault: () => {} });
    
    assert.ok(renderer.view.panX !== initialPanX || renderer.view.panY !== initialPanY, 'Pan should change on shift+drag');
  });
  
  it('should handle touch events for rotation', { timeout: 2000 }, () => {
    const initialRotateY = renderer.view.rotateY;
    
    renderer.onTouchStart({ touches: [{ clientX: 100, clientY: 100 }], preventDefault: () => {} });
    renderer.onTouchMove({ touches: [{ clientX: 150, clientY: 100 }], preventDefault: () => {} });
    renderer.onTouchEnd({ touches: [], preventDefault: () => {} });
    
    assert.ok(renderer.view.rotateY !== initialRotateY, 'Rotation should change on touch drag');
  });
  
  it('should handle pinch zoom with two fingers', { timeout: 2000 }, () => {
    const initialZoom = renderer.view.zoom;
    
    renderer.onTouchStart({ touches: [{ clientX: 100, clientY: 100 }, { clientX: 200, clientY: 100 }], preventDefault: () => {} });
    renderer.onTouchMove({ touches: [{ clientX: 50, clientY: 100 }, { clientX: 250, clientY: 100 }], preventDefault: () => {} });
    renderer.onTouchEnd({ touches: [], preventDefault: () => {} });
    
    assert.ok(renderer.view.zoom > initialZoom, 'Zoom should increase as fingers move apart');
  });
  
  it('should handle two-finger pan', { timeout: 2000 }, () => {
    const initialPanX = renderer.view.panX;
    
    renderer.onTouchStart({ touches: [{ clientX: 100, clientY: 100 }, { clientX: 200, clientY: 100 }], preventDefault: () => {} });
    renderer.onTouchMove({ touches: [{ clientX: 120, clientY: 100 }, { clientX: 220, clientY: 100 }], preventDefault: () => {} });
    renderer.onTouchEnd({ touches: [], preventDefault: () => {} });
    
    assert.ok(renderer.view.panX !== initialPanX, 'PanX should change on two-finger pan');
  });
  
  it('should resize canvas and viewport', { timeout: 2000 }, () => {
    renderer.resize(800, 600);
    
    assert.strictEqual(renderer.canvas.width, 800, 'Canvas width should update');
    assert.strictEqual(renderer.canvas.height, 600, 'Canvas height should update');
    assert.strictEqual(renderer.options.width, 800, 'Options width should update');
    assert.strictEqual(renderer.options.height, 600, 'Options height should update');
    assert.strictEqual(mockGL.viewportWidth, 800, 'GL viewport width should update');
    assert.strictEqual(mockGL.viewportHeight, 600, 'GL viewport height should update');
  });
  
  it('should throw error for unsupported chart type', { timeout: 2000 }, () => {
    const testData = { x: [0, 1], y: [0, 1], z: [[0, 1], [1, 2]] };
    
    assert.throws(() => {
      renderer.setData(testData, 'scatter');
    }, /Unsupported chart type/, 'Should throw for unsupported chart type');
  });
  
  it('should render overlay with axis labels and legend', { timeout: 2000 }, () => {
    const testData = {
      x: [0, 1, 2],
      y: [0, 1, 2],
      z: [[0, 1, 2], [1, 2, 3], [2, 3, 4]],
      seriesName: 'Test'
    };
    
    renderer.setData(testData, 'surface');
    renderer.render();
    
    assert.ok(renderer.overlayCanvas, 'Overlay canvas should exist');
    assert.ok(renderer.overlayCtx, 'Overlay context should exist');
  });
  
  it('should clean up resources on destroy', { timeout: 2000 }, () => {
    const testData = { x: [0, 1], y: [0, 1], z: [[0, 1], [1, 2]] };
    renderer.setData(testData, 'surface');
    
    const program = renderer.program;
    const buffers = renderer.buffers;
    
    renderer.destroy();
    
    assert.ok(!mockGL.programs.has(program), 'Program should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.position), 'Position buffer should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.normal), 'Normal buffer should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.value), 'Value buffer should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.index), 'Index buffer should be deleted');
  });
});