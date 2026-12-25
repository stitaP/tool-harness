// GridSight 3D scatter chart (US0057): WebGL POINTS with per-point position, colour and size.
//
// Data points are mapped into the cube [-1, 1]^3 (each axis scaled from its own data range), so the camera of
// public/js/charts/Chart3DInteraction.js (rotate / zoom / pan, column-major view matrix, Y up) frames them. The pure
// functions below (buffers, colours, sizes, matrices, culling) are exported and tested in node without a GPU; the
// Scatter3D class only moves their output into WebGL buffers and issues one drawArrays(POINTS) call per frame, which
// keeps 10,000+ points at 60 fps on ordinary hardware.

export const DEFAULT_PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d'];

const DEFAULTS = {
  colorMin: '#2563eb',     // continuous colour ramp, low end
  colorMax: '#dc2626',     // continuous colour ramp, high end
  color: '#2563eb',        // one colour when no colour field is mapped
  palette: DEFAULT_PALETTE, // categorical colours
  minSize: 3,              // point size in CSS pixels for the smallest size value
  maxSize: 14,
  size: 6,                 // point size when no size field is mapped
  fov: Math.PI / 4,
  near: 0.1,
  far: 100,
  background: [1, 1, 1, 1],
};

/** '#rrggbb' or '#rgb' → [r, g, b] in 0..1. */
export function hexToRgb(hex) {
  let h = String(hex).replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`Invalid colour: ${hex}`);
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Smallest and largest finite value of a list ({min: 0, max: 0} when there is none). */
export function extent(values) {
  let min = Infinity, max = -Infinity;
  for (const v of values) if (Number.isFinite(v)) { if (v < min) min = v; if (v > max) max = v; }
  return min === Infinity ? { min: 0, max: 0 } : { min, max };
}

/** Map v from [min, max] to [-1, 1]; a flat axis (min === max) maps to 0. */
export function toUnit(v, min, max) {
  return max === min ? 0 : ((v - min) / (max - min)) * 2 - 1;
}

const field = (p, f) => (typeof f === 'function' ? f(p) : p?.[f]);

/**
 * Turn data rows into the typed arrays the shader reads.
 * @param {object[]} rows - data rows (objects or arrays)
 * @param {object} map - which field holds x, y, z and optional color / size: a key or a function (row) => value.
 *   color: numbers → continuous ramp colorMin..colorMax; anything else → categories from the palette.
 *   size: numbers → minSize..maxSize.
 * @returns {{count, positions: Float32Array, colors: Float32Array, sizes: Float32Array, bounds, categories: Map, skipped}}
 */
export function buildPointBuffers(rows, map = { x: 'x', y: 'y', z: 'z' }, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const pts = [];
  let skipped = 0;
  for (const r of rows ?? []) {
    const x = Number(field(r, map.x)), y = Number(field(r, map.y)), z = Number(field(r, map.z));
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) pts.push({ r, x, y, z });
    else skipped++;
  }
  const n = pts.length;
  const bounds = { x: extent(pts.map((p) => p.x)), y: extent(pts.map((p) => p.y)), z: extent(pts.map((p) => p.z)) };
  const positions = new Float32Array(n * 3), colors = new Float32Array(n * 3), sizes = new Float32Array(n);

  const colorValues = map.color != null ? pts.map((p) => field(p.r, map.color)) : null;
  const numericColor = colorValues && colorValues.every((v) => v === null || v === undefined || v === '' || Number.isFinite(Number(v)));
  const colorRange = numericColor ? extent(colorValues.map(Number)) : null;
  const categories = new Map();
  const lo = hexToRgb(o.colorMin), hi = hexToRgb(o.colorMax), flat = hexToRgb(o.color);
  const paletteRgb = o.palette.map(hexToRgb);

  const sizeValues = map.size != null ? pts.map((p) => Number(field(p.r, map.size))) : null;
  const sizeRange = sizeValues ? extent(sizeValues) : null;

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    positions[i * 3] = toUnit(p.x, bounds.x.min, bounds.x.max);
    positions[i * 3 + 1] = toUnit(p.y, bounds.y.min, bounds.y.max);
    positions[i * 3 + 2] = toUnit(p.z, bounds.z.min, bounds.z.max);

    let rgb = flat;
    if (colorValues) {
      const v = colorValues[i];
      if (numericColor) {
        const t = colorRange.max === colorRange.min ? 0.5 : (Number(v) - colorRange.min) / (colorRange.max - colorRange.min);
        rgb = Number.isFinite(t) ? lo.map((c, k) => c + (hi[k] - c) * t) : flat;
      } else {
        const key = String(v);
        if (!categories.has(key)) categories.set(key, categories.size);
        rgb = paletteRgb[categories.get(key) % paletteRgb.length];
      }
    }
    colors.set(rgb, i * 3);

    let s = o.size;
    if (sizeValues && Number.isFinite(sizeValues[i])) {
      const t = sizeRange.max === sizeRange.min ? 0.5 : (sizeValues[i] - sizeRange.min) / (sizeRange.max - sizeRange.min);
      s = o.minSize + (o.maxSize - o.minSize) * t;
    }
    sizes[i] = s;
  }
  return { count: n, positions, colors, sizes, bounds, categories, skipped };
}

// ---- column-major 4x4 matrices (same layout as WebGL and Chart3DInteraction) ----

export function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    out[c * 4 + r] = s;
  }
  return out;
}

export function mat4Perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
}

export function mat4LookAt(eye, center, up) {
  let f = [center[0] - eye[0], center[1] - eye[1], center[2] - eye[2]];
  const fl = Math.hypot(...f); f = f.map((v) => v / fl);
  let s = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
  const sl = Math.hypot(...s); s = s.map((v) => v / sl);
  const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, eye), -dot(u, eye), dot(f, eye), 1]);
}

/** The default camera: 4 units away, looking at the cube's centre, slightly from above and the side. */
export function defaultViewMatrix() {
  return mat4LookAt([2.2, 1.8, 2.8], [0, 0, 0], [0, 1, 0]);
}

/** Clip-space position of a point: mvp × [x, y, z, 1]. */
export function project(mvp, x, y, z) {
  return [0, 1, 2, 3].map((r) => mvp[r] * x + mvp[4 + r] * y + mvp[8 + r] * z + mvp[12 + r]);
}

/**
 * Frustum culling: indices of the points inside the view volume (-w ≤ x, y, z ≤ w), with `margin` in clip units so a
 * point whose centre is just off screen but whose disc is still visible is kept.
 */
export function visibleIndices(positions, mvp, margin = 0) {
  const out = [];
  for (let i = 0; i < positions.length / 3; i++) {
    const [x, y, z, w] = project(mvp, positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    const m = w * (1 + margin);
    if (w > 0 && x >= -m && x <= m && y >= -m && y <= m && z >= -w && z <= w) out.push(i);
  }
  return out;
}

export const VERTEX_SHADER = `#version 300 es
in vec3 aPosition;
in vec3 aColor;
in float aSize;
uniform mat4 uMVP;
uniform float uPixelRatio;
out vec3 vColor;
void main() {
  gl_Position = uMVP * vec4(aPosition, 1.0);
  gl_PointSize = aSize * uPixelRatio;
  vColor = aColor;
}`;

export const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
in vec3 vColor;
out vec4 outColor;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r = dot(d, d);
  if (r > 0.25) discard;                       // round points
  float edge = smoothstep(0.25, 0.16, r);      // soft anti-aliased rim
  outColor = vec4(vColor * (0.85 + 0.15 * edge), 1.0);
}`;

/**
 * WebGL2 3D scatter chart.
 *   const chart = new Scatter3D(canvas, { interaction });   // interaction: a Chart3DInteraction (optional)
 *   chart.setData(rows, { x: 'age', y: 'income', z: 'spend', color: 'segment', size: 'orders' });
 *   chart.render();
 * Pass a WebGL2 context as `options.gl` to draw into an existing context (also how the tests run it).
 */
export class Scatter3D {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.options = { ...DEFAULTS, ...options };
    this.interaction = options.interaction ?? null;
    this.gl = options.gl ?? canvas?.getContext?.('webgl2', { antialias: true });
    if (!this.gl) throw new Error('WebGL2 is not available in this browser');
    this.viewMatrix = defaultViewMatrix();
    this.data = null;
    this.drawCount = 0;
    this._initGl();
  }

  _initGl() {
    const gl = this.gl;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader compile failed: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Shader link failed: ${gl.getProgramInfoLog(p)}`);
    this.program = p;
    this.loc = {
      aPosition: gl.getAttribLocation(p, 'aPosition'),
      aColor: gl.getAttribLocation(p, 'aColor'),
      aSize: gl.getAttribLocation(p, 'aSize'),
      uMVP: gl.getUniformLocation(p, 'uMVP'),
      uPixelRatio: gl.getUniformLocation(p, 'uPixelRatio'),
    };
    this.buffers = { position: gl.createBuffer(), color: gl.createBuffer(), size: gl.createBuffer() };
  }

  /** Load data rows; see buildPointBuffers for `map`. Returns the built buffers (counts, bounds, categories). */
  setData(rows, map, options = {}) {
    Object.assign(this.options, options);
    const gl = this.gl;
    this.data = buildPointBuffers(rows, map, this.options);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.position);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.positions, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.color);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.colors, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.size);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.sizes, gl.STATIC_DRAW);
    return this.data;
  }

  /** Use a fixed view matrix (column-major) instead of the interaction's camera. */
  setViewMatrix(m) { this.viewMatrix = new Float32Array(m); }

  /** The current model-view-projection matrix for a drawing surface of width × height. */
  mvp(width, height) {
    const view = this.interaction?.getViewMatrix?.() ?? this.viewMatrix;
    const proj = mat4Perspective(this.options.fov, width / Math.max(1, height), this.options.near, this.options.far);
    return mat4Multiply(proj, view);
  }

  /** Draw one frame. Returns how many points are in view (all points are sent; the GPU clips the rest). */
  render() {
    const gl = this.gl;
    const w = gl.drawingBufferWidth ?? this.canvas?.width ?? 1, h = gl.drawingBufferHeight ?? this.canvas?.height ?? 1;
    gl.viewport(0, 0, w, h);
    gl.clearColor(...this.options.background);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.data?.count) { this.drawCount = 0; return 0; }
    const mvp = this.mvp(w, h);
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.loc.uMVP, false, mvp);
    gl.uniform1f(this.loc.uPixelRatio, globalThis.devicePixelRatio ?? 1);
    const attr = (buf, loc, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0); };
    attr(this.buffers.position, this.loc.aPosition, 3);
    attr(this.buffers.color, this.loc.aColor, 3);
    attr(this.buffers.size, this.loc.aSize, 1);
    gl.drawArrays(gl.POINTS, 0, this.data.count);
    this.drawCount = this.data.count;
    return this.data.count;
  }

  /** Points currently inside the view volume (for hover, tooltips and a "n of m shown" note). */
  visible(margin = 0.05) {
    if (!this.data) return [];
    const gl = this.gl;
    return visibleIndices(this.data.positions, this.mvp(gl.drawingBufferWidth ?? 1, gl.drawingBufferHeight ?? 1), margin);
  }

  destroy() {
    const gl = this.gl;
    for (const b of Object.values(this.buffers ?? {})) gl.deleteBuffer(b);
    if (this.program) gl.deleteProgram(this.program);
    this.data = null;
  }
}

export default Scatter3D;
