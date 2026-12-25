// GridSight 3D Column Chart Tests (US0058)
// Tests for WebGL instanced cube mesh rendering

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
  lastDrawCall: null,
  lastClearMask: 0,
  vertexAttribDivisorCalls: [],
  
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
      program.attributes.set('aBaseX', { location: 2 });
      program.attributes.set('aBaseZ', { location: 3 });
      program.attributes.set('aHeight', { location: 4 });
      program.attributes.set('aColor', { location: 5 });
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
  
  vertexAttribDivisor(location, divisor) {
    this.vertexAttribDivisorCalls.push({ location, divisor });
  },
  
  // Draw methods
  drawElements(mode, count, type, offset) {
    this.lastDrawCall = { mode, count, type, offset, instanced: false };
  },
  
  drawElementsInstanced(mode, count, type, offset, instanceCount) {
    this.lastDrawCall = { mode, count, type, offset, instanced: true, instanceCount };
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
    this.lastClearColor = [r, g, b, a];
  },
  
  enable(cap) {
    this.enabledCaps = this.enabledCaps || new Set();
    this.enabledCaps.add(cap);
  },
  
  depthFunc(func) {
    this.lastDepthFunc = func;
  },
  
  cullFace(mode) {
    this.lastCullFaceMode = mode;
  },
  
  frontFace(mode) {
    this.lastFrontFaceMode = mode;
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

// NOW import the module after setting up mocks
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';

const column3dModule = await import('../../src/charts3d/Column3D.js');
const Column3D = column3dModule.Column3D;

describe('Column3D', { timeout: 5000 }, () => {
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
    mockGL.vertexAttribDivisorCalls = [];
    
    canvas = createMockCanvas();
  });
  
  after(() => {
    if (renderer) {
      renderer.destroy();
    }
  });

  it('should create WebGL2 context', { timeout: 2000 }, () => {
    renderer = new Column3D({ canvas });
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

  it('should create cube mesh with 24 vertices and 36 indices', { timeout: 2000 }, () => {
    assert.ok(renderer.buffers, 'Buffers should be created');
    assert.ok(renderer.buffers.position, 'Position buffer should exist');
    assert.ok(renderer.buffers.normal, 'Normal buffer should exist');
    assert.ok(renderer.buffers.index, 'Index buffer should exist');
    
    // Cube has 24 vertices (6 faces × 4 vertices)
    const positionData = renderer.buffers.position.data;
    assert.ok(positionData, 'Position data should exist');
    assert.strictEqual(positionData.length, 24 * 3, 'Should have 24 vertices × 3 components');
    
    // Cube has 36 indices (6 faces × 2 triangles × 3 vertices)
    const indexData = renderer.buffers.index.data;
    assert.ok(indexData, 'Index data should exist');
    assert.strictEqual(indexData.length, 36, 'Should have 36 indices for cube');
    assert.strictEqual(renderer.indexCount, 36, 'Index count should be 36');
  });

  it('should set data and build instance buffers for 10x10 grid', { timeout: 2000 }, () => {
    const x = Array.from({ length: 10 }, (_, i) => i);
    const y = Array.from({ length: 10 }, (_, i) => i);
    const z = Array.from({ length: 10 }, (_, j) => 
      Array.from({ length: 10 }, (_, i) => (i + 1) * (j + 1))
    );
    
    const testData = { x, y, z };
    renderer.setData(testData);
    
    assert.strictEqual(renderer.instanceCount, 100, 'Should have 100 instances for 10x10 grid');
    assert.ok(renderer.buffers.instanceBaseX, 'Instance baseX buffer should exist');
    assert.ok(renderer.buffers.instanceBaseZ, 'Instance baseZ buffer should exist');
    assert.ok(renderer.buffers.instanceHeight, 'Instance height buffer should exist');
    assert.ok(renderer.buffers.instanceColor, 'Instance color buffer should exist');
    
    const baseXData = renderer.buffers.instanceBaseX.data;
    const baseZData = renderer.buffers.instanceBaseZ.data;
    const heightData = renderer.buffers.instanceHeight.data;
    const colorData = renderer.buffers.instanceColor.data;
    
    assert.strictEqual(baseXData.length, 100, 'Should have 100 baseX values');
    assert.strictEqual(baseZData.length, 100, 'Should have 100 baseZ values');
    assert.strictEqual(heightData.length, 100, 'Should have 100 height values');
    assert.strictEqual(colorData.length, 300, 'Should have 300 color values (100 × 3)');
  });

  it('should map column heights exactly to data values', { timeout: 2000 }, () => {
    const x = [0, 1, 2];
    const y = [0, 1];
    const z = [
      [10, 20, 30],
      [40, 50, 60]
    ];
    
    const testData = { x, y, z };
    renderer.setData(testData);
    
    const heightData = renderer.buffers.instanceHeight.data;
    // Values should match exactly
    assert.strictEqual(heightData[0], 10, 'First column height should be 10');
    assert.strictEqual(heightData[1], 20, 'Second column height should be 20');
    assert.strictEqual(heightData[2], 30, 'Third column height should be 30');
    assert.strictEqual(heightData[3], 40, 'Fourth column height should be 40');
    assert.strictEqual(heightData[4], 50, 'Fifth column height should be 50');
    assert.strictEqual(heightData[5], 60, 'Sixth column height should be 60');
  });

  it('should handle negative values extending below base plane', { timeout: 2000 }, () => {
    const x = [0, 1];
    const y = [0];
    const z = [[-10, 20]];
    
    const testData = { x, y, z };
    renderer.setData(testData);
    
    const heightData = renderer.buffers.instanceHeight.data;
    assert.strictEqual(heightData[0], -10, 'Negative value should be preserved');
    assert.strictEqual(heightData[1], 20, 'Positive value should be preserved');
    assert.strictEqual(renderer.valueRange.min, -10, 'Min value should be -10');
    assert.strictEqual(renderer.valueRange.max, 20, 'Max value should be 20');
  });

  it('should encode color by value (color mapping)', { timeout: 2000 }, () => {
    const x = [0, 1];
    const y = [0];
    const z = [[0, 100]];
    
    const testData = { x, y, z };
    renderer.setData(testData);
    
    const colorData = renderer.buffers.instanceColor.data;
    // First column (value 0) should be colorMin (blue-ish)
    // Last column (value 100) should be colorMax (red-ish)
    assert.ok(colorData[0] < colorData[2], 'Min value should have more blue (colorMin)');
    assert.ok(colorData[3] > colorData[5], 'Max value should have more red (colorMax)');
  });

  it('should render with instanced draw call', { timeout: 2000 }, () => {
    const x = Array.from({ length: 10 }, (_, i) => i);
    const y = Array.from({ length: 10 }, (_, i) => i);
    const z = Array.from({ length: 10 }, (_, j) => 
      Array.from({ length: 10 }, (_, i) => i + j)
    );
    
    const testData = { x, y, z };
    renderer.setData(testData);
    renderer.render();
    
    assert.ok(mockGL.lastDrawCall, 'Draw call should be made');
    assert.ok(mockGL.lastDrawCall.instanced, 'Should use instanced draw call');
    assert.strictEqual(mockGL.lastDrawCall.mode, mockGL.TRIANGLES, 'Should draw triangles');
    assert.strictEqual(mockGL.lastDrawCall.count, 36, 'Should draw 36 indices per instance');
    assert.strictEqual(mockGL.lastDrawCall.instanceCount, 100, 'Should draw 100 instances');
    assert.ok(mockGL.lastClearMask & mockGL.COLOR_BUFFER_BIT, 'Color buffer should be cleared');
    assert.ok(mockGL.lastClearMask & mockGL.DEPTH_BUFFER_BIT, 'Depth buffer should be cleared');
  });

  it('should set vertexAttribDivisor to 1 for instance attributes', { timeout: 2000 }, () => {
    const x = [0, 1];
    const y = [0];
    const z = [[1, 2]];
    renderer.setData({ x, y, z });
    renderer.render();
    
    const divisorCalls = mockGL.vertexAttribDivisorCalls;
    const instanceDivisors = divisorCalls.filter(c => c.divisor === 1);
    assert.ok(instanceDivisors.length >= 4, 'Should have at least 4 instance attributes with divisor 1');
  });

  it('should align base positions to categorical grid', { timeout: 2000 }, () => {
    const x = [0, 2, 4]; // Non-uniform spacing
    const y = [0, 3];
    const z = [
      [1, 2, 3],
      [4, 5, 6]
    ];
    
    const testData = { x, y, z };
    renderer.setData(testData);
    
    const baseXData = renderer.buffers.instanceBaseX.data;
    const baseZData = renderer.buffers.instanceBaseZ.data;
    
    // Check baseX values match x coordinates
    assert.strictEqual(baseXData[0], 0, 'First column X should be 0');
    assert.strictEqual(baseXData[1], 2, 'Second column X should be 2');
    assert.strictEqual(baseXData[2], 4, 'Third column X should be 4');
    assert.strictEqual(baseXData[3], 0, 'Fourth column X should be 0');
    assert.strictEqual(baseXData[4], 2, 'Fifth column X should be 2');
    assert.strictEqual(baseXData[5], 4, 'Sixth column X should be 4');
    
    // Check baseZ values match y coordinates
    assert.strictEqual(baseZData[0], 0, 'First row Z should be 0');
    assert.strictEqual(baseZData[1], 0, 'Second row Z should be 0');
    assert.strictEqual(baseZData[2], 0, 'Third row Z should be 0');
    assert.strictEqual(baseZData[3], 3, 'Fourth row Z should be 3');
    assert.strictEqual(baseZData[4], 3, 'Fifth row Z should be 3');
    assert.strictEqual(baseZData[5], 3, 'Sixth row Z should be 3');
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

  it('should render overlay with axis labels', { timeout: 2000 }, () => {
    const x = [0, 1];
    const y = [0];
    const z = [[1, 2]];
    // The overlay canvas is created by the host page and handed to the
    // renderer through `options.overlayCanvas` (src/ never touches document).
    const overlayCanvas = createMockCanvas();
    const overlayRenderer = new Column3D({ canvas: createMockCanvas(), overlayCanvas });
    overlayRenderer.setData({ x, y, z });
    overlayRenderer.render();

    assert.ok(overlayRenderer.overlayCanvas, 'Overlay canvas should exist');
    assert.ok(overlayRenderer.overlayCtx, 'Overlay context should exist');
    assert.strictEqual(overlayRenderer.overlayCanvas.width, overlayRenderer.options.width);
    assert.strictEqual(overlayRenderer.overlayCanvas.height, overlayRenderer.options.height);
    overlayRenderer.destroy();
  });

  it('should clean up resources on destroy', { timeout: 2000 }, () => {
    const x = [0, 1];
    const y = [0];
    const z = [[1, 2]];
    renderer.setData({ x, y, z });
    
    const program = renderer.program;
    const buffers = renderer.buffers;
    
    renderer.destroy();
    
    assert.ok(!mockGL.programs.has(program), 'Program should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.position), 'Position buffer should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.normal), 'Normal buffer should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.index), 'Index buffer should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.instanceBaseX), 'Instance baseX buffer should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.instanceBaseZ), 'Instance baseZ buffer should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.instanceHeight), 'Instance height buffer should be deleted');
    assert.ok(!mockGL.buffers.has(buffers.instanceColor), 'Instance color buffer should be deleted');
  });

  it('should verify cube vertex positions in world space for unit cube', { timeout: 2000 }, () => {
    const positionData = renderer.buffers.position.data;
    
    // Check front face vertices (z = 0.5)
    assert.strictEqual(positionData[0], -0.5, 'Front bottom-left X');
    assert.strictEqual(positionData[1], -0.5, 'Front bottom-left Y');
    assert.strictEqual(positionData[2], 0.5, 'Front bottom-left Z');
    
    assert.strictEqual(positionData[3], 0.5, 'Front bottom-right X');
    assert.strictEqual(positionData[4], -0.5, 'Front bottom-right Y');
    assert.strictEqual(positionData[5], 0.5, 'Front bottom-right Z');
    
    assert.strictEqual(positionData[6], 0.5, 'Front top-right X');
    assert.strictEqual(positionData[7], 0.5, 'Front top-right Y');
    assert.strictEqual(positionData[8], 0.5, 'Front top-right Z');
    
    assert.strictEqual(positionData[9], -0.5, 'Front top-left X');
    assert.strictEqual(positionData[10], 0.5, 'Front top-left Y');
    assert.strictEqual(positionData[11], 0.5, 'Front top-left Z');
    
    // Check back face vertices (z = -0.5)
    assert.strictEqual(positionData[12], -0.5, 'Back bottom-left X');
    assert.strictEqual(positionData[13], -0.5, 'Back bottom-left Y');
    assert.strictEqual(positionData[14], -0.5, 'Back bottom-left Z');
    
    // Check top face vertices (y = 0.5)
    assert.strictEqual(positionData[24], -0.5, 'Top back-left X');
    assert.strictEqual(positionData[25], 0.5, 'Top back-left Y');
    assert.strictEqual(positionData[26], -0.5, 'Top back-left Z');
    
    // Check bottom face vertices (y = -0.5)
    assert.strictEqual(positionData[36], -0.5, 'Bottom back-left X');
    assert.strictEqual(positionData[37], -0.5, 'Bottom back-left Y');
    assert.strictEqual(positionData[38], -0.5, 'Bottom back-left Z');
    
    // Check right face vertices (x = 0.5)
    assert.strictEqual(positionData[48], 0.5, 'Right bottom-back X');
    assert.strictEqual(positionData[49], -0.5, 'Right bottom-back Y');
    assert.strictEqual(positionData[50], -0.5, 'Right bottom-back Z');
    
    // Check left face vertices (x = -0.5)
    assert.strictEqual(positionData[60], -0.5, 'Left bottom-back X');
    assert.strictEqual(positionData[61], -0.5, 'Left bottom-back Y');
    assert.strictEqual(positionData[62], -0.5, 'Left bottom-back Z');
  });

  it('should verify cube normals point outward', { timeout: 2000 }, () => {
    const normalData = renderer.buffers.normal.data;
    
    // Front face normals (0, 0, 1)
    assert.strictEqual(normalData[0], 0, 'Front normal X');
    assert.strictEqual(normalData[1], 0, 'Front normal Y');
    assert.strictEqual(normalData[2], 1, 'Front normal Z');
    
    // Back face normals (0, 0, -1)
    assert.strictEqual(normalData[12], 0, 'Back normal X');
    assert.strictEqual(normalData[13], 0, 'Back normal Y');
    assert.strictEqual(normalData[14], -1, 'Back normal Z');
    
    // Top face normals (0, 1, 0)
    assert.strictEqual(normalData[24], 0, 'Top normal X');
    assert.strictEqual(normalData[25], 1, 'Top normal Y');
    assert.strictEqual(normalData[26], 0, 'Top normal Z');
    
    // Bottom face normals (0, -1, 0)
    assert.strictEqual(normalData[36], 0, 'Bottom normal X');
    assert.strictEqual(normalData[37], -1, 'Bottom normal Y');
    assert.strictEqual(normalData[38], 0, 'Bottom normal Z');
    
    // Right face normals (1, 0, 0)
    assert.strictEqual(normalData[48], 1, 'Right normal X');
    assert.strictEqual(normalData[49], 0, 'Right normal Y');
    assert.strictEqual(normalData[50], 0, 'Right normal Z');
    
    // Left face normals (-1, 0, 0)
    assert.strictEqual(normalData[60], -1, 'Left normal X');
    assert.strictEqual(normalData[61], 0, 'Left normal Y');
    assert.strictEqual(normalData[62], 0, 'Left normal Z');
  });
});