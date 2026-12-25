// GridSight 3D Column Chart Renderer (US0058)
// WebGL instanced cube mesh for 3D column charts

/**
 * Column3D - Renders 3D column charts using WebGL instanced drawing
 * Each column is a cube mesh instanced with base position, height, and color
 */
export class Column3D {
  /**
   * @param {Object} options
   * @param {HTMLCanvasElement} options.canvas - Canvas element
   * @param {number} [options.width=400] - Canvas width
   * @param {number} [options.height=300] - Canvas height
   * @param {string} [options.backgroundColor='#ffffff'] - Background color
   * @param {string} [options.colorMin='#2563eb'] - Color for minimum values
   * @param {string} [options.colorMax='#dc2626'] - Color for maximum values
   * @param {boolean} [options.enableLighting=true] - Enable lighting
   * @param {boolean} [options.showGrid=true] - Show base grid lines
   * @param {boolean} [options.showAxes=true] - Show axis labels
   * @param {Object} [options.overlayCanvas] - Optional 2D canvas used for the
   *   axis-label / legend overlay. The host page creates it; src/ never touches
   *   `document` itself so the module stays runnable in plain Node.js (US01012).
   */
  constructor(options = {}) {
    this.canvas = options.canvas;
    this.options = {
      width: options.width || 400,
      height: options.height || 300,
      backgroundColor: options.backgroundColor || '#ffffff',
      colorMin: options.colorMin || '#2563eb',
      colorMax: options.colorMax || '#dc2626',
      enableLighting: options.enableLighting !== false,
      showGrid: options.showGrid !== false,
      showAxes: options.showAxes !== false,
    };
    this.overlayCanvasOption = options.overlayCanvas || null;

    this.gl = null;
    this.program = null;
    this.buffers = null;
    this.instanceCount = 0;
    this.data = null;
    this.valueRange = { min: 0, max: 1 };
    this.colorMin = [0, 0, 1];
    this.colorMax = [1, 0, 0];
    this.view = { rotateX: -0.5, rotateY: 0.5, zoom: 1.0, panX: 0.0, panY: 0.0 };
    this.interaction = {
      isDragging: false, isPanning: false, lastX: 0, lastY: 0,
      velocityX: 0, velocityY: 0, velocityZoom: 0, animationFrame: null
    };
    this.overlayCanvas = null;
    this.overlayCtx = null;

    this.initGL();
    this.setupInteraction();
    this.startAnimationLoop();
  }

  initGL() {
    const gl = this.canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true });
    if (!gl) throw new Error('WebGL2 not supported');
    this.gl = gl;

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);

    const bg = this.hexToRgb(this.options.backgroundColor);
    gl.clearColor(bg[0], bg[1], bg[2], 1.0);

    this.program = this.createProgram(gl, this.vertexShaderSource(), this.fragmentShaderSource());

    this.uModelViewProjection = gl.getUniformLocation(this.program, 'uModelViewProjection');
    this.uModelView = gl.getUniformLocation(this.program, 'uModelView');
    this.uNormalMatrix = gl.getUniformLocation(this.program, 'uNormalMatrix');
    this.uLightDirection = gl.getUniformLocation(this.program, 'uLightDirection');
    this.uMinValue = gl.getUniformLocation(this.program, 'uMinValue');
    this.uMaxValue = gl.getUniformLocation(this.program, 'uMaxValue');
    this.uColorMin = gl.getUniformLocation(this.program, 'uColorMin');
    this.uColorMax = gl.getUniformLocation(this.program, 'uColorMax');
    this.uUseLighting = gl.getUniformLocation(this.program, 'uUseLighting');

    this.aPosition = gl.getAttribLocation(this.program, 'aPosition');
    this.aNormal = gl.getAttribLocation(this.program, 'aNormal');
    this.aBaseX = gl.getAttribLocation(this.program, 'aBaseX');
    this.aBaseZ = gl.getAttribLocation(this.program, 'aBaseZ');
    this.aHeight = gl.getAttribLocation(this.program, 'aHeight');
    this.aColor = gl.getAttribLocation(this.program, 'aColor');

    this.colorMin = this.hexToRgb(this.options.colorMin);
    this.colorMax = this.hexToRgb(this.options.colorMax);

    this.createCubeMesh();
    this.createOverlayCanvas();
  }

  createCubeMesh() {
    const gl = this.gl;

    // Cube vertices (24 vertices = 6 faces × 4 vertices)
    // Each face has 4 vertices with normals pointing outward
    const positions = new Float32Array([
      // Front face (z = 0.5)
      -0.5, -0.5,  0.5,
       0.5, -0.5,  0.5,
       0.5,  0.5,  0.5,
      -0.5,  0.5,  0.5,
      // Back face (z = -0.5)
      -0.5, -0.5, -0.5,
      -0.5,  0.5, -0.5,
       0.5,  0.5, -0.5,
       0.5, -0.5, -0.5,
      // Top face (y = 0.5)
      -0.5,  0.5, -0.5,
      -0.5,  0.5,  0.5,
       0.5,  0.5,  0.5,
       0.5,  0.5, -0.5,
      // Bottom face (y = -0.5)
      -0.5, -0.5, -0.5,
       0.5, -0.5, -0.5,
       0.5, -0.5,  0.5,
      -0.5, -0.5,  0.5,
      // Right face (x = 0.5)
       0.5, -0.5, -0.5,
       0.5,  0.5, -0.5,
       0.5,  0.5,  0.5,
       0.5, -0.5,  0.5,
      // Left face (x = -0.5)
      -0.5, -0.5, -0.5,
      -0.5, -0.5,  0.5,
      -0.5,  0.5,  0.5,
      -0.5,  0.5, -0.5,
    ]);

    const normals = new Float32Array([
      // Front
       0,  0,  1,  0,  0,  1,  0,  0,  1,  0,  0,  1,
      // Back
       0,  0, -1,  0,  0, -1,  0,  0, -1,  0,  0, -1,
      // Top
       0,  1,  0,  0,  1,  0,  0,  1,  0,  0,  1,  0,
      // Bottom
       0, -1,  0,  0, -1,  0,  0, -1,  0,  0, -1,  0,
      // Right
       1,  0,  0,  1,  0,  0,  1,  0,  0,  1,  0,  0,
      // Left
      -1,  0,  0, -1,  0,  0, -1,  0,  0, -1,  0,  0,
    ]);

    const indices = new Uint16Array([
      0, 1, 2,  2, 3, 0,      // Front
      4, 5, 6,  6, 7, 4,      // Back
      8, 9, 10, 10, 11, 8,    // Top
      12, 13, 14, 14, 15, 12, // Bottom
      16, 17, 18, 18, 19, 16, // Right
      20, 21, 22, 22, 23, 20, // Left
    ]);

    this.buffers = {
      position: this.createBuffer(gl, positions),
      normal: this.createBuffer(gl, normals),
      index: this.createIndexBuffer(gl, indices),
      instanceBaseX: null,
      instanceBaseZ: null,
      instanceHeight: null,
      instanceColor: null,
    };
    this.indexCount = indices.length;
  }

  createBuffer(gl, data, usage = gl.STATIC_DRAW) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    return buffer;
  }

  createIndexBuffer(gl, data, usage = gl.STATIC_DRAW) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, usage);
    return buffer;
  }

  createProgram(gl, vertexSource, fragmentSource) {
    const vertexShader = this.createShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = this.createShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error('Program linking failed: ' + gl.getProgramInfoLog(program));
    }
    return program;
  }

  createShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error('Shader compilation failed: ' + gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  vertexShaderSource() {
    return `#version 300 es
precision highp float;

attribute vec3 aPosition;
attribute vec3 aNormal;
attribute float aBaseX;
attribute float aBaseZ;
attribute float aHeight;
attribute vec3 aColor;

uniform mat4 uModelViewProjection;
uniform mat4 uModelView;
uniform mat3 uNormalMatrix;
uniform vec3 uLightDirection;

varying vec3 vNormal;
varying vec3 vPosition;
varying vec3 vColor;
varying float vIntensity;

void main() {
  // Scale Y by height (cube is 1 unit tall, centered at 0)
  vec3 scaledPos = aPosition;
  scaledPos.y *= aHeight;
  
  // Translate to base position (base is at y=0, cube center at y=height/2)
  vec3 worldPos = scaledPos + vec3(aBaseX, aHeight * 0.5, aBaseZ);
  
  vec4 mvPosition = uModelView * vec4(worldPos, 1.0);
  gl_Position = uModelViewProjection * vec4(worldPos, 1.0);
  
  vPosition = mvPosition.xyz;
  vNormal = normalize(uNormalMatrix * aNormal);
  vColor = aColor;
  
  float diffuse = max(dot(vNormal, normalize(uLightDirection)), 0.0);
  vIntensity = 0.3 + 0.7 * diffuse;
}
`;
  }

  fragmentShaderSource() {
    return `#version 300 es
precision mediump float;

uniform bool uUseLighting;
varying vec3 vNormal;
varying vec3 vPosition;
varying vec3 vColor;
varying float vIntensity;

void main() {
  vec3 color = vColor;
  if (uUseLighting) {
    color *= vIntensity;
  }
  gl_FragColor = vec4(color, 1.0);
}
`;
  }

  hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? [
      parseInt(result[1], 16) / 255,
      parseInt(result[2], 16) / 255,
      parseInt(result[3], 16) / 255
    ] : [0, 0, 0];
  }

  createOverlayCanvas() {
    // The overlay element is created by the host page and handed in through
    // `options.overlayCanvas`; src/ never touches `document` itself so the
    // module stays runnable in plain Node.js (card US01012).
    const overlay = this.overlayCanvasOption;
    if (!overlay) return;
    this.overlayCanvas = overlay;
    this.overlayCanvas.width = this.options.width;
    this.overlayCanvas.height = this.options.height;
    this.overlayCtx = this.overlayCanvas.getContext('2d');
  }

  setupInteraction() {
    const canvas = this.canvas;
    canvas.addEventListener('mousedown', this.onMouseDown.bind(this));
    canvas.addEventListener('mousemove', this.onMouseMove.bind(this));
    canvas.addEventListener('mouseup', this.onMouseUp.bind(this));
    canvas.addEventListener('mouseleave', this.onMouseUp.bind(this));
    canvas.addEventListener('wheel', this.onWheel.bind(this), { passive: false });
    canvas.addEventListener('touchstart', this.onTouchStart.bind(this), { passive: false });
    canvas.addEventListener('touchmove', this.onTouchMove.bind(this), { passive: false });
    canvas.addEventListener('touchend', this.onTouchEnd.bind(this));
  }

  onMouseDown(event) {
    event.preventDefault();
    this.interaction.isDragging = true;
    this.interaction.isPanning = event.shiftKey;
    this.interaction.lastX = event.clientX;
    this.interaction.lastY = event.clientY;
    this.interaction.velocityX = 0;
    this.interaction.velocityY = 0;
    if (this.interaction.animationFrame) {
      cancelAnimationFrame(this.interaction.animationFrame);
      this.interaction.animationFrame = null;
    }
  }

  onMouseMove(event) {
    if (!this.interaction.isDragging) return;
    const dx = event.clientX - this.interaction.lastX;
    const dy = event.clientY - this.interaction.lastY;
    if (this.interaction.isPanning) {
      this.view.panX += dx * 0.01 / this.view.zoom;
      this.view.panY -= dy * 0.01 / this.view.zoom;
    } else {
      this.view.rotateY += dx * 0.01;
      this.view.rotateX += dy * 0.01;
      this.view.rotateX = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.view.rotateX));
    }
    this.interaction.velocityX = dx * 0.5;
    this.interaction.velocityY = dy * 0.5;
    this.interaction.lastX = event.clientX;
    this.interaction.lastY = event.clientY;
  }

  onMouseUp(event) {
    this.interaction.isDragging = false;
    this.interaction.isPanning = false;
    this.startInertia();
  }

  onWheel(event) {
    event.preventDefault();
    const zoomFactor = event.deltaY > 0 ? 0.9 : 1.1;
    this.view.zoom *= zoomFactor;
    this.view.zoom = Math.max(0.1, Math.min(10, this.view.zoom));
    this.interaction.velocityZoom = (zoomFactor - 1) * 5;
  }

  onTouchStart(event) {
    event.preventDefault();
    if (event.touches.length === 1) {
      this.interaction.isDragging = true;
      this.interaction.isPanning = false;
      this.interaction.lastX = event.touches[0].clientX;
      this.interaction.lastY = event.touches[0].clientY;
    } else if (event.touches.length === 2) {
      this.interaction.isDragging = false;
      this.interaction.isPanning = true;
      const touch1 = event.touches[0];
      const touch2 = event.touches[1];
      this.interaction.lastTouchDistance = Math.hypot(touch1.clientX - touch2.clientX, touch1.clientY - touch2.clientY);
      this.interaction.lastTouchCenterX = (touch1.clientX + touch2.clientX) / 2;
      this.interaction.lastTouchCenterY = (touch1.clientY + touch2.clientY) / 2;
    }
    if (this.interaction.animationFrame) {
      cancelAnimationFrame(this.interaction.animationFrame);
      this.interaction.animationFrame = null;
    }
  }

  onTouchMove(event) {
    event.preventDefault();
    if (event.touches.length === 1 && this.interaction.isDragging) {
      const dx = event.touches[0].clientX - this.interaction.lastX;
      const dy = event.touches[0].clientY - this.interaction.lastY;
      this.view.rotateY += dx * 0.01;
      this.view.rotateX += dy * 0.01;
      this.view.rotateX = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.view.rotateX));
      this.interaction.velocityX = dx * 0.5;
      this.interaction.velocityY = dy * 0.5;
      this.interaction.lastX = event.touches[0].clientX;
      this.interaction.lastY = event.touches[0].clientY;
    } else if (event.touches.length === 2 && this.interaction.isPanning) {
      const touch1 = event.touches[0];
      const touch2 = event.touches[1];
      const distance = Math.hypot(touch1.clientX - touch2.clientX, touch1.clientY - touch2.clientY);
      const centerX = (touch1.clientX + touch2.clientX) / 2;
      const centerY = (touch1.clientY + touch2.clientY) / 2;
      if (this.interaction.lastTouchDistance > 0) {
        const zoomFactor = distance / this.interaction.lastTouchDistance;
        this.view.zoom *= zoomFactor;
        this.view.zoom = Math.max(0.1, Math.min(10, this.view.zoom));
        this.interaction.velocityZoom = (zoomFactor - 1) * 5;
      }
      const panX = centerX - this.interaction.lastTouchCenterX;
      const panY = centerY - this.interaction.lastTouchCenterY;
      this.view.panX += panX * 0.01 / this.view.zoom;
      this.view.panY -= panY * 0.01 / this.view.zoom;
      this.interaction.lastTouchDistance = distance;
      this.interaction.lastTouchCenterX = centerX;
      this.interaction.lastTouchCenterY = centerY;
    }
  }

  onTouchEnd(event) {
    if (event.touches.length < 2) this.interaction.isPanning = false;
    if (event.touches.length === 0) this.interaction.isDragging = false;
    this.startInertia();
  }

  startInertia() {
    const animate = () => {
      const friction = 0.95;
      this.interaction.velocityX *= friction;
      this.interaction.velocityY *= friction;
      this.interaction.velocityZoom *= friction;
      if (Math.abs(this.interaction.velocityX) > 0.01 || Math.abs(this.interaction.velocityY) > 0.01) {
        this.view.rotateY += this.interaction.velocityX * 0.01;
        this.view.rotateX += this.interaction.velocityY * 0.01;
        this.view.rotateX = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.view.rotateX));
      }
      if (Math.abs(this.interaction.velocityZoom) > 0.001) {
        this.view.zoom *= (1 + this.interaction.velocityZoom * 0.01);
        this.view.zoom = Math.max(0.1, Math.min(10, this.view.zoom));
      }
      if (Math.abs(this.interaction.velocityX) > 0.01 || Math.abs(this.interaction.velocityY) > 0.01 || Math.abs(this.interaction.velocityZoom) > 0.001) {
        this.interaction.animationFrame = requestAnimationFrame(animate);
      } else {
        this.interaction.animationFrame = null;
      }
    };
    this.interaction.animationFrame = requestAnimationFrame(animate);
  }

  startAnimationLoop() {
    const renderLoop = () => {
      this.render();
      this.renderAnimationFrame = requestAnimationFrame(renderLoop);
    };
    this.renderAnimationFrame = requestAnimationFrame(renderLoop);
  }

  /**
   * Set data for 3D column chart
   * @param {Object} data
   * @param {number[]} data.x - X category positions
   * @param {number[]} data.y - Y category positions  
   * @param {number[][]} data.z - 2D array of values [y][x]
   * @param {string[]} [data.seriesNames] - Series names for color encoding
   * @param {string[]} [data.colors] - Colors per series
   */
  setData(data) {
    this.data = data;
    this.valueRange = this.findValueRange(data);
    this.buildInstanceBuffers(data);
  }

  findValueRange(data) {
    let min = Infinity, max = -Infinity;
    for (const row of data.z) {
      for (const val of row) {
        if (val < min) min = val;
        if (val > max) max = val;
      }
    }
    if (min === max) max = min + 1;
    return { min, max };
  }

  buildInstanceBuffers(data) {
    const gl = this.gl;
    const { x, y, z } = data;
    const nx = x.length;
    const ny = y.length;

    const instanceCount = nx * ny;
    const baseX = new Float32Array(instanceCount);
    const baseZ = new Float32Array(instanceCount);
    const heights = new Float32Array(instanceCount);
    const colors = new Float32Array(instanceCount * 3);

    let idx = 0;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const value = z[j][i];
        baseX[idx] = x[i];
        baseZ[idx] = y[j];
        heights[idx] = value;
        
        // Color mapping based on value
        const t = (value - this.valueRange.min) / (this.valueRange.max - this.valueRange.min);
        const clampedT = Math.max(0, Math.min(1, t));
        colors[idx * 3] = this.colorMin[0] + (this.colorMax[0] - this.colorMin[0]) * clampedT;
        colors[idx * 3 + 1] = this.colorMin[1] + (this.colorMax[1] - this.colorMin[1]) * clampedT;
        colors[idx * 3 + 2] = this.colorMin[2] + (this.colorMax[2] - this.colorMin[2]) * clampedT;
        idx++;
      }
    }

    this.instanceCount = instanceCount;

    if (this.buffers.instanceBaseX) gl.deleteBuffer(this.buffers.instanceBaseX);
    if (this.buffers.instanceBaseZ) gl.deleteBuffer(this.buffers.instanceBaseZ);
    if (this.buffers.instanceHeight) gl.deleteBuffer(this.buffers.instanceHeight);
    if (this.buffers.instanceColor) gl.deleteBuffer(this.buffers.instanceColor);

    this.buffers.instanceBaseX = this.createBuffer(gl, baseX);
    this.buffers.instanceBaseZ = this.createBuffer(gl, baseZ);
    this.buffers.instanceHeight = this.createBuffer(gl, heights);
    this.buffers.instanceColor = this.createBuffer(gl, colors);
  }

  setView(rotateX, rotateY, zoom, panX, panY) {
    this.view.rotateX = rotateX;
    this.view.rotateY = rotateY;
    this.view.zoom = zoom;
    this.view.panX = panX;
    this.view.panY = panY;
  }

  getView() {
    return { ...this.view };
  }

  resize(width, height) {
    this.options.width = width;
    this.options.height = height;
    this.canvas.width = width;
    this.canvas.height = height;
    if (this.overlayCanvas) {
      this.overlayCanvas.width = width;
      this.overlayCanvas.height = height;
    }
    this.gl.viewport(0, 0, width, height);
  }

  render() {
    if (!this.data || !this.buffers || !this.program || this.instanceCount === 0) return;

    const gl = this.gl;
    const { width, height } = this.options;

    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);

    const aspect = width / height;
    const projection = this.mat4Perspective(Math.PI / 4, aspect, 0.1, 100);
    
    const cameraDistance = 5 / this.view.zoom;
    const eye = [
      this.view.panX + cameraDistance * Math.sin(this.view.rotateY) * Math.cos(this.view.rotateX),
      this.view.panY + cameraDistance * Math.sin(this.view.rotateX),
      cameraDistance * Math.cos(this.view.rotateY) * Math.cos(this.view.rotateX)
    ];
    const center = [this.view.panX, this.view.panY, 0];
    const up = [0, 0, 1];
    const view = this.mat4LookAt(eye, center, up);
    
    const model = this.mat4Identity();
    const modelView = this.mat4Multiply(view, model);
    const modelViewProjection = this.mat4Multiply(projection, modelView);
    const normalMatrix = this.mat3InverseTranspose(this.mat3FromMat4(modelView));

    gl.uniformMatrix4fv(this.uModelViewProjection, false, modelViewProjection);
    gl.uniformMatrix4fv(this.uModelView, false, modelView);
    gl.uniformMatrix3fv(this.uNormalMatrix, false, normalMatrix);
    gl.uniform3fv(this.uLightDirection, new Float32Array([1, 1, 1]));
    gl.uniform1f(this.uMinValue, this.valueRange.min);
    gl.uniform1f(this.uMaxValue, this.valueRange.max);
    gl.uniform3fv(this.uColorMin, new Float32Array(this.colorMin));
    gl.uniform3fv(this.uColorMax, new Float32Array(this.colorMax));
    gl.uniform1i(this.uUseLighting, this.options.enableLighting ? 1 : 0);

    // Bind base attributes
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.position);
    gl.enableVertexAttribArray(this.aPosition);
    gl.vertexAttribPointer(this.aPosition, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.normal);
    gl.enableVertexAttribArray(this.aNormal);
    gl.vertexAttribPointer(this.aNormal, 3, gl.FLOAT, false, 0, 0);

    // Bind instance attributes
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.instanceBaseX);
    gl.enableVertexAttribArray(this.aBaseX);
    gl.vertexAttribPointer(this.aBaseX, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(this.aBaseX, 1);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.instanceBaseZ);
    gl.enableVertexAttribArray(this.aBaseZ);
    gl.vertexAttribPointer(this.aBaseZ, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(this.aBaseZ, 1);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.instanceHeight);
    gl.enableVertexAttribArray(this.aHeight);
    gl.vertexAttribPointer(this.aHeight, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(this.aHeight, 1);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.instanceColor);
    gl.enableVertexAttribArray(this.aColor);
    gl.vertexAttribPointer(this.aColor, 3, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(this.aColor, 1);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers.index);
    gl.drawElementsInstanced(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0, this.instanceCount);

    this.renderOverlay();
  }

  renderOverlay() {
    if (!this.overlayCtx || !this.data || !this.options.showAxes) return;
    const ctx = this.overlayCtx;
    const { width, height } = this.options;
    ctx.clearRect(0, 0, width, height);
    ctx.font = '12px system-ui';
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('X', width - 30, height / 2);
    ctx.fillText('Y', width / 2, 30);
    ctx.fillText('Z', 30, height / 2);
  }

  // Matrix math utilities
  mat4Identity() {
    return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  }
  mat4Multiply(a, b) {
    const r = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[i*4+k] * b[k*4+j];
      r[i*4+j] = sum;
    }
    return r;
  }
  mat4Perspective(fovy, aspect, near, far) {
    const f = 1.0 / Math.tan(fovy / 2);
    return new Float32Array([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)/(near-far),-1, 0,0,(2*far*near)/(near-far),0]);
  }
  mat4LookAt(eye, center, up) {
    const f = [center[0]-eye[0], center[1]-eye[1], center[2]-eye[2]];
    const flen = Math.hypot(...f); f[0]/=flen; f[1]/=flen; f[2]/=flen;
    const s = [f[1]*up[2]-f[2]*up[1], f[2]*up[0]-f[0]*up[2], f[0]*up[1]-f[1]*up[0]];
    const slen = Math.hypot(...s); s[0]/=slen; s[1]/=slen; s[2]/=slen;
    const u = [s[1]*f[2]-s[2]*f[1], s[2]*f[0]-s[0]*f[2], s[0]*f[1]-s[1]*f[0]];
    return new Float32Array([s[0],u[0],-f[0],0, s[1],u[1],-f[1],0, s[2],u[2],-f[2],0, 0,0,0,1]);
  }
  mat3FromMat4(m) {
    return new Float32Array([m[0],m[1],m[2], m[4],m[5],m[6], m[8],m[9],m[10]]);
  }
  mat3InverseTranspose(m) {
    const a=m[0],b=m[1],c=m[2], d=m[3],e=m[4],f=m[5], g=m[6],h=m[7],i=m[8];
    const det = a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g);
    if (Math.abs(det) < 1e-10) return new Float32Array([1,0,0,0,1,0,0,0,1]);
    const inv = 1/det;
    return new Float32Array([
      (e*i-f*h)*inv, (c*h-b*i)*inv, (b*f-c*e)*inv,
      (f*g-d*i)*inv, (a*i-c*g)*inv, (c*d-a*f)*inv,
      (d*h-e*g)*inv, (b*g-a*h)*inv, (a*e-b*d)*inv
    ]);
  }

  destroy() {
    if (this.interaction.animationFrame) cancelAnimationFrame(this.interaction.animationFrame);
    if (this.renderAnimationFrame) cancelAnimationFrame(this.renderAnimationFrame);
    if (this.program) this.gl.deleteProgram(this.program);
    if (this.buffers) {
      Object.values(this.buffers).forEach(b => b && this.gl.deleteBuffer(b));
    }
    this.overlayCanvas?.remove();
  }
}

export default Column3D;