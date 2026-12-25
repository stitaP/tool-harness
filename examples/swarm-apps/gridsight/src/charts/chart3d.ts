// GridSight 3D WebGL Chart Renderer (US0034)
// Core WebGL setup, shader compilation, buffer management, Chart3DRenderer class

export interface Chart3DData {
  x: number[];
  y: number[];
  z: number[][];
  seriesName?: string;
}

export interface Chart3DOptions {
  width?: number;
  height?: number;
  title?: string;
  showLegend?: boolean;
  showAxes?: boolean;
  backgroundColor?: string;
  colorMin?: string;
  colorMax?: string;
  enableLighting?: boolean;
  /**
   * Optional 2D canvas used for the axis-label / legend overlay.
   * The host page creates it; src/ never touches `document` itself.
   */
  overlayCanvas?: {
    width: number;
    height: number;
    getContext(contextId: '2d'): unknown;
    remove?: () => void;
  };
}

export interface ViewState {
  rotateX: number;
  rotateY: number;
  zoom: number;
  panX: number;
  panY: number;
}

export interface InteractionState {
  isDragging: boolean;
  isPanning: boolean;
  lastX: number;
  lastY: number;
  lastTouchDistance: number;
  lastTouchCenterX: number;
  lastTouchCenterY: number;
  velocityX: number;
  velocityY: number;
  velocityZoom: number;
  animationFrame: number | null;
}

/**
 * Structural 2D canvas context used for the axis-label / legend overlay.
 *
 * Declared locally (instead of referencing the DOM `CanvasRenderingContext2D`
 * type) so that src/ stays free of browser globals — card US01012 requires
 * every module under src/ to be runnable in plain Node.js.
 */
export interface OverlayGradient {
  addColorStop(offset: number, color: string): void;
}

export interface OverlayContext2D {
  font: string;
  fillStyle: unknown;
  strokeStyle: unknown;
  textAlign: string;
  textBaseline: string;
  clearRect(x: number, y: number, width: number, height: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  strokeRect(x: number, y: number, width: number, height: number): void;
  fillText(text: string, x: number, y: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): OverlayGradient;
}

const DEFAULT_OPTIONS: Required<Chart3DOptions> = {
  width: 400,
  height: 300,
  title: '',
  showLegend: true,
  showAxes: true,
  backgroundColor: '#ffffff',
  colorMin: '#2563eb',
  colorMax: '#dc2626',
  enableLighting: true,
};

const DEFAULT_VIEW: ViewState = {
  rotateX: -0.5,
  rotateY: 0.5,
  zoom: 1.0,
  panX: 0.0,
  panY: 0.0,
};

const VERTEX_SHADER_SOURCE = `#version 300 es
// GridSight 3D Chart Vertex Shader
// High precision for positions, medium for colors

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
  // Transform position
  vec4 mvPosition = uModelView * vec4(aPosition, 1.0);
  gl_Position = uModelViewProjection * vec4(aPosition, 1.0);
  
  // Pass world position for lighting
  vPosition = mvPosition.xyz;
  
  // Transform normal
  vNormal = normalize(uNormalMatrix * aNormal);
  
  // Pass value for color mapping
  vValue = aValue;
  
  // Compute lighting intensity (Lambertian)
  float diffuse = max(dot(vNormal, normalize(uLightDirection)), 0.0);
  vIntensity = 0.3 + 0.7 * diffuse;
}
`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
// GridSight 3D Chart Fragment Shader
// Medium precision for colors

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
}
`;

// Utility functions
function hexToRgb(hex: string): [number, number, number] {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? [
    parseInt(result[1], 16) / 255,
    parseInt(result[2], 16) / 255,
    parseInt(result[3], 16) / 255
  ] : [0, 0, 0];
}

function createShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const error = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compilation failed: ${error}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, vertexShader: WebGLShader, fragmentShader: WebGLShader): WebGLProgram {
  const program = gl.createProgram()!;
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const error = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Program linking failed: ${error}`);
  }
  return program;
}

function createBuffer(gl: WebGL2RenderingContext, data: Float32Array, usage: number = gl.STATIC_DRAW): WebGLBuffer {
  const buffer = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  return buffer;
}

function createIndexBuffer(gl: WebGL2RenderingContext, data: Uint16Array, usage: number = gl.STATIC_DRAW): WebGLBuffer {
  const buffer = gl.createBuffer()!;
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, usage);
  return buffer;
}

// Matrix math utilities
function mat4Identity(): Float32Array {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
  ]);
}

function mat4Multiply(a: Float32Array, b: Float32Array): Float32Array {
  const result = new Float32Array(16);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[i * 4 + k] * b[k * 4 + j];
      }
      result[i * 4 + j] = sum;
    }
  }
  return result;
}

function mat4RotateX(angle: number): Float32Array {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return new Float32Array([
    1, 0, 0, 0,
    0, c, -s, 0,
    0, s, c, 0,
    0, 0, 0, 1
  ]);
}

function mat4RotateY(angle: number): Float32Array {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return new Float32Array([
    c, 0, s, 0,
    0, 1, 0, 0,
    -s, 0, c, 0,
    0, 0, 0, 1
  ]);
}

function mat4Scale(sx: number, sy: number, sz: number): Float32Array {
  return new Float32Array([
    sx, 0, 0, 0,
    0, sy, 0, 0,
    0, 0, sz, 0,
    0, 0, 0, 1
  ]);
}

function mat4Translate(tx: number, ty: number, tz: number): Float32Array {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    tx, ty, tz, 1
  ]);
}

function mat4Perspective(fovy: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovy / 2);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) / (near - far), -1,
    0, 0, (2 * far * near) / (near - far), 0
  ]);
}

function mat4LookAt(eye: [number, number, number], center: [number, number, number], up: [number, number, number]): Float32Array {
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

  return new Float32Array([
    s[0], u[0], -f[0], 0,
    s[1], u[1], -f[1], 0,
    s[2], u[2], -f[2], 0,
    0, 0, 0, 1
  ]);
}

function mat3FromMat4(m: Float32Array): Float32Array {
  return new Float32Array([
    m[0], m[1], m[2],
    m[4], m[5], m[6],
    m[8], m[9], m[10]
  ]);
}

function mat3InverseTranspose(m: Float32Array): Float32Array {
  // For 3x3 matrix, compute inverse transpose
  const a = m[0], b = m[1], c = m[2];
  const d = m[3], e = m[4], f = m[5];
  const g = m[6], h = m[7], i = m[8];

  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-10) return new Float32Array([1,0,0, 0,1,0, 0,0,1]);

  const invDet = 1 / det;
  return new Float32Array([
    (e * i - f * h) * invDet, (c * h - b * i) * invDet, (b * f - c * e) * invDet,
    (f * g - d * i) * invDet, (a * i - c * g) * invDet, (c * d - a * f) * invDet,
    (d * h - e * g) * invDet, (b * g - a * h) * invDet, (a * e - b * d) * invDet
  ]);
}
// Surface mesh generation
function generateSurfaceMesh(data: Chart3DData): { positions: Float32Array; normals: Float32Array; values: Float32Array; indices: Uint16Array } {
  const { x, y, z } = data;
  const nx = x.length;
  const ny = y.length;
  
  const positions: number[] = [];
  const normals: number[] = [];
  const values: number[] = [];
  const indices: number[] = [];
  
  // Generate vertices
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      positions.push(x[i], y[j], z[j][i]);
      values.push(z[j][i]);
    }
  }
  
  // Compute normals using central differences
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      let nx_val = 0, ny_val = 0, nz_val = 1;
      
      if (i > 0 && i < nx - 1 && j > 0 && j < ny - 1) {
        const dzdx = (z[j][i + 1] - z[j][i - 1]) / (x[i + 1] - x[i - 1]);
        const dzdy = (z[j + 1][i] - z[j - 1][i]) / (y[j + 1] - y[j - 1]);
        const len = Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
        nx_val = -dzdx / len;
        ny_val = -dzdy / len;
        nz_val = 1 / len;
      }
      
      normals.push(nx_val, ny_val, nz_val);
    }
  }
  
  // Generate triangle indices (two triangles per quad)
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      const b = j * nx + i + 1;
      const c = (j + 1) * nx + i;
      const d = (j + 1) * nx + i + 1;
      
      // Triangle 1: a, b, d
      indices.push(a, b, d);
      // Triangle 2: d, c, a
      indices.push(d, c, a);
    }
  }
  
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    values: new Float32Array(values),
    indices: new Uint16Array(indices)
  };
}

// Find min/max values in data
function findValueRange(data: Chart3DData): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const row of data.z) {
    for (const val of row) {
      if (val < min) min = val;
      if (val > max) max = val;
    }
  }
  if (min === max) { max = min + 1; }
  return { min, max };
}

export class Chart3DRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private overlayCanvas: Chart3DOptions['overlayCanvas'];
  private overlayCtx: OverlayContext2D | null;
  private program: WebGLProgram | null = null;
  private buffers: { position: WebGLBuffer; normal: WebGLBuffer; value: WebGLBuffer; index: WebGLBuffer } | null = null;
  private indexCount: number = 0;
  private data: Chart3DData | null = null;
  private options: Required<Chart3DOptions>;
  private view: ViewState;
  private interaction: InteractionState;
  private valueRange: { min: number; max: number } = { min: 0, max: 1 };
  private colorMin: [number, number, number] = [0, 0, 1];
  private colorMax: [number, number, number] = [1, 0, 0];
  private resizeObserver: ResizeObserver | null = null;
  
  // Uniform locations
  private uModelViewProjection: WebGLUniformLocation | null = null;
  private uModelView: WebGLUniformLocation | null = null;
  private uNormalMatrix: WebGLUniformLocation | null = null;
  private uLightDirection: WebGLUniformLocation | null = null;
  private uMinValue: WebGLUniformLocation | null = null;
  private uMaxValue: WebGLUniformLocation | null = null;
  private uColorMin: WebGLUniformLocation | null = null;
  private uColorMax: WebGLUniformLocation | null = null;
  private uUseLighting: WebGLUniformLocation | null = null;
  
  // Attribute locations
  private aPosition: number = -1;
  private aNormal: number = -1;
  private aValue: number = -1;

  constructor(canvas: HTMLCanvasElement, options: Chart3DOptions = {}) {
    this.canvas = canvas;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.view = { ...DEFAULT_VIEW };
    this.interaction = {
      isDragging: false,
      isPanning: false,
      lastX: 0,
      lastY: 0,
      lastTouchDistance: 0,
      lastTouchCenterX: 0,
      lastTouchCenterY: 0,
      velocityX: 0,
      velocityY: 0,
      velocityZoom: 0,
      animationFrame: null
    };
    
    // Set canvas size
    this.canvas.width = this.options.width;
    this.canvas.height = this.options.height;
    
    // Get WebGL2 context
    const gl = this.canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true });
    if (!gl) {
      throw new Error('WebGL2 not supported');
    }
    this.gl = gl;
    
    // Create overlay canvas for axis labels and legend.
    // The overlay element is created by the host page and handed in through
    // `options.overlayCanvas`; src/ never touches `document` itself so the
    // module stays runnable in plain Node.js (card US01012).
    const overlay = options.overlayCanvas;
    if (overlay) {
      this.overlayCanvas = overlay;
      this.overlayCanvas.width = this.options.width;
      this.overlayCanvas.height = this.options.height;
      this.overlayCtx = this.overlayCanvas.getContext('2d') as unknown as OverlayContext2D;
    }
    
    // Initialize WebGL
    this.initGL();
    this.setupInteraction();
    this.startAnimationLoop();
  }

  private initGL(): void {
    const gl = this.gl;
    
    // Enable depth testing
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    
    // Clear color
    const bg = hexToRgb(this.options.backgroundColor);
    gl.clearColor(bg[0], bg[1], bg[2], 1.0);
    
    // Compile shaders
    const vertexShader = createShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    this.program = createProgram(gl, vertexShader, fragmentShader);
    
    // Get uniform locations
    this.uModelViewProjection = gl.getUniformLocation(this.program, 'uModelViewProjection');
    this.uModelView = gl.getUniformLocation(this.program, 'uModelView');
    this.uNormalMatrix = gl.getUniformLocation(this.program, 'uNormalMatrix');
    this.uLightDirection = gl.getUniformLocation(this.program, 'uLightDirection');
    this.uMinValue = gl.getUniformLocation(this.program, 'uMinValue');
    this.uMaxValue = gl.getUniformLocation(this.program, 'uMaxValue');
    this.uColorMin = gl.getUniformLocation(this.program, 'uColorMin');
    this.uColorMax = gl.getUniformLocation(this.program, 'uColorMax');
    this.uUseLighting = gl.getUniformLocation(this.program, 'uUseLighting');
    
    // Get attribute locations
    this.aPosition = gl.getAttribLocation(this.program, 'aPosition');
    this.aNormal = gl.getAttribLocation(this.program, 'aNormal');
    this.aValue = gl.getAttribLocation(this.program, 'aValue');
    
    // Set color range
    this.colorMin = hexToRgb(this.options.colorMin);
    this.colorMax = hexToRgb(this.options.colorMax);
  }

  private setupInteraction(): void {
    const canvas = this.canvas;
    
    // Mouse events
    canvas.addEventListener('mousedown', this.onMouseDown.bind(this));
    canvas.addEventListener('mousemove', this.onMouseMove.bind(this));
    canvas.addEventListener('mouseup', this.onMouseUp.bind(this));
    canvas.addEventListener('mouseleave', this.onMouseUp.bind(this));
    canvas.addEventListener('wheel', this.onWheel.bind(this), { passive: false });
    
    // Touch events
    canvas.addEventListener('touchstart', this.onTouchStart.bind(this), { passive: false });
    canvas.addEventListener('touchmove', this.onTouchMove.bind(this), { passive: false });
    canvas.addEventListener('touchend', this.onTouchEnd.bind(this));
    
    // Resize observer
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
  }

  private onMouseDown(event: MouseEvent): void {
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

  private onMouseMove(event: MouseEvent): void {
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

  private onMouseUp(event: MouseEvent): void {
    this.interaction.isDragging = false;
    this.interaction.isPanning = false;
    this.startInertia();
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    const zoomFactor = event.deltaY > 0 ? 0.9 : 1.1;
    this.view.zoom *= zoomFactor;
    this.view.zoom = Math.max(0.1, Math.min(10, this.view.zoom));
    this.interaction.velocityZoom = (zoomFactor - 1) * 5;
  }

  private onTouchStart(event: TouchEvent): void {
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

  private onTouchMove(event: TouchEvent): void {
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
      
      // Pinch zoom
      if (this.interaction.lastTouchDistance > 0) {
        const zoomFactor = distance / this.interaction.lastTouchDistance;
        this.view.zoom *= zoomFactor;
        this.view.zoom = Math.max(0.1, Math.min(10, this.view.zoom));
        this.interaction.velocityZoom = (zoomFactor - 1) * 5;
      }
      
      // Two-finger pan
      const panX = centerX - this.interaction.lastTouchCenterX;
      const panY = centerY - this.interaction.lastTouchCenterY;
      this.view.panX += panX * 0.01 / this.view.zoom;
      this.view.panY -= panY * 0.01 / this.view.zoom;
      
      this.interaction.lastTouchDistance = distance;
      this.interaction.lastTouchCenterX = centerX;
      this.interaction.lastTouchCenterY = centerY;
    }
  }

  private onTouchEnd(event: TouchEvent): void {
    if (event.touches.length < 2) {
      this.interaction.isPanning = false;
    }
    if (event.touches.length === 0) {
      this.interaction.isDragging = false;
    }
    this.startInertia();
  }

  private startInertia(): void {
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

  private startAnimationLoop(): void {
    const renderLoop = () => {
      this.render();
      requestAnimationFrame(renderLoop);
    };
    requestAnimationFrame(renderLoop);
  }

  setData(data: Chart3DData, chartType: string = 'surface'): void {
    if (chartType !== 'surface') {
      throw new Error(`Unsupported chart type: ${chartType}. Only 'surface' is supported.`);
    }
    this.data = data;
    this.valueRange = findValueRange(data);
    this.buildBuffers(data);
  }

  private buildBuffers(data: Chart3DData): void {
    const gl = this.gl;
    const mesh = generateSurfaceMesh(data);
    
    // Clean up old buffers
    if (this.buffers) {
      gl.deleteBuffer(this.buffers.position);
      gl.deleteBuffer(this.buffers.normal);
      gl.deleteBuffer(this.buffers.value);
      gl.deleteBuffer(this.buffers.index);
    }
    
    this.buffers = {
      position: createBuffer(gl, mesh.positions),
      normal: createBuffer(gl, mesh.normals),
      value: createBuffer(gl, mesh.values),
      index: createIndexBuffer(gl, mesh.indices)
    };
    this.indexCount = mesh.indices.length;
  }

  setView(rotateX: number, rotateY: number, zoom: number, panX: number, panY: number): void {
    this.view.rotateX = rotateX;
    this.view.rotateY = rotateY;
    this.view.zoom = zoom;
    this.view.panX = panX;
    this.view.panY = panY;
  }

  getView(): ViewState {
    return { ...this.view };
  }

  resize(width: number, height: number): void {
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

  render(): void {
    if (!this.data || !this.buffers || !this.program) return;
    
    const gl = this.gl;
    const { width, height } = this.options;
    
    // Clear
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    
    // Use program
    gl.useProgram(this.program);
    
    // Compute matrices
    const aspect = width / height;
    const projection = mat4Perspective(Math.PI / 4, aspect, 0.1, 100);
    
    // Camera position based on zoom
    const cameraDistance = 5 / this.view.zoom;
    const eye: [number, number, number] = [
      this.view.panX + cameraDistance * Math.sin(this.view.rotateY) * Math.cos(this.view.rotateX),
      this.view.panY + cameraDistance * Math.sin(this.view.rotateX),
      cameraDistance * Math.cos(this.view.rotateY) * Math.cos(this.view.rotateX)
    ];
    const center: [number, number, number] = [this.view.panX, this.view.panY, 0];
    const up: [number, number, number] = [0, 0, 1];
    const view = mat4LookAt(eye, center, up);
    
    // Model matrix (identity for now, centered at origin)
    const model = mat4Identity();
    
    // Model-view matrix
    const modelView = mat4Multiply(view, model);
    
    // Model-view-projection matrix
    const modelViewProjection = mat4Multiply(projection, modelView);
    
    // Normal matrix
    const normalMatrix = mat3InverseTranspose(mat3FromMat4(modelView));
    
    // Set uniforms
    gl.uniformMatrix4fv(this.uModelViewProjection, false, modelViewProjection);
    gl.uniformMatrix4fv(this.uModelView, false, modelView);
    gl.uniformMatrix3fv(this.uNormalMatrix, false, normalMatrix);
    gl.uniform3fv(this.uLightDirection, new Float32Array([1, 1, 1]));
    gl.uniform1f(this.uMinValue, this.valueRange.min);
    gl.uniform1f(this.uMaxValue, this.valueRange.max);
    gl.uniform3fv(this.uColorMin, new Float32Array(this.colorMin));
    gl.uniform3fv(this.uColorMax, new Float32Array(this.colorMax));
    gl.uniform1i(this.uUseLighting, this.options.enableLighting ? 1 : 0);
    
    // Bind attributes
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.position);
    gl.enableVertexAttribArray(this.aPosition);
    gl.vertexAttribPointer(this.aPosition, 3, gl.FLOAT, false, 0, 0);
    
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.normal);
    gl.enableVertexAttribArray(this.aNormal);
    gl.vertexAttribPointer(this.aNormal, 3, gl.FLOAT, false, 0, 0);
    
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.value);
    gl.enableVertexAttribArray(this.aValue);
    gl.vertexAttribPointer(this.aValue, 1, gl.FLOAT, false, 0, 0);
    
    // Bind index buffer and draw
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers.index);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
    
    // Render overlay (axis labels, legend)
    this.renderOverlay();
  }

  private renderOverlay(): void {
    const ctx = this.overlayCtx;
    if (!ctx) return;
    const { width, height } = this.options;
    
    ctx.clearRect(0, 0, width, height);
    
    if (!this.data || !this.options.showAxes) return;
    
    // Draw axis labels (simplified - project 3D axes to 2D)
    ctx.font = '12px system-ui';
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    
    // X axis label
    ctx.fillText('X', width - 30, height / 2);
    // Y axis label
    ctx.fillText('Y', width / 2, 30);
    // Z axis label
    ctx.fillText('Z', 30, height / 2);
    
    // Draw legend
    if (this.options.showLegend && this.data) {
      this.renderLegend(ctx);
    }
  }

  private renderLegend(ctx: OverlayContext2D): void {
    const { width, height } = this.options;
    const legendWidth = 100;
    const legendHeight = 150;
    const x = width - legendWidth - 20;
    const y = 20;
    
    // Background
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillRect(x, y, legendWidth, legendHeight);
    ctx.strokeStyle = '#e2e8f0';
    ctx.strokeRect(x, y, legendWidth, legendHeight);
    
    // Title
    ctx.font = '12px system-ui';
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.fillText(this.data?.seriesName || 'Value', x + 10, y + 20);
    
    // Color gradient
    const gradient = ctx.createLinearGradient(x + 10, y + 30, x + 10, y + 30 + 100);
    gradient.addColorStop(0, this.options.colorMax);
    gradient.addColorStop(1, this.options.colorMin);
    ctx.fillStyle = gradient;
    ctx.fillRect(x + 10, y + 30, 20, 100);
    ctx.strokeStyle = '#94a3b8';
    ctx.strokeRect(x + 10, y + 30, 20, 100);
    
    // Min/max labels
    ctx.font = '10px system-ui';
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'right';
    ctx.fillText(this.valueRange.max.toFixed(2), x + 5, y + 35);
    ctx.fillText(this.valueRange.min.toFixed(2), x + 5, y + 130);
  }

  destroy(): void {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
    if (this.interaction.animationFrame) {
      cancelAnimationFrame(this.interaction.animationFrame);
    }
    if (this.program) {
      this.gl.deleteProgram(this.program);
    }
    if (this.buffers) {
      this.gl.deleteBuffer(this.buffers.position);
      this.gl.deleteBuffer(this.buffers.normal);
      this.gl.deleteBuffer(this.buffers.value);
      this.gl.deleteBuffer(this.buffers.index);
    }
    this.overlayCanvas?.remove?.();
  }
}

export default Chart3DRenderer;