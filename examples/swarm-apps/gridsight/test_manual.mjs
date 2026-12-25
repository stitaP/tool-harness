// Manual test for Chart3DRenderer

global.requestAnimationFrame = (cb) => setTimeout(cb, 16);
global.cancelAnimationFrame = (id) => clearTimeout(id);
global.ResizeObserver = class ResizeObserver { observe() {} disconnect() {} };

const mockGL = {
  VERTEX_SHADER: 0x8B31, FRAGMENT_SHADER: 0x8B30, COMPILE_STATUS: 0x8B81, LINK_STATUS: 0x8B82,
  ARRAY_BUFFER: 0x8892, ELEMENT_ARRAY_BUFFER: 0x8893, STATIC_DRAW: 0x88E4,
  FLOAT: 0x1406, UNSIGNED_SHORT: 0x1403, TRIANGLES: 0x0004,
  DEPTH_TEST: 0x0B71, LEQUAL: 0x0203, CULL_FACE: 0x0B44, BACK: 0x0405, CCW: 0x0901,
  COLOR_BUFFER_BIT: 0x00004000, DEPTH_BUFFER_BIT: 0x00000100,
  shaders: new Map(), programs: new Map(), buffers: new Map(),
  currentProgram: null, boundArrayBuffer: null, boundElementArrayBuffer: null,
  enabledAttributes: new Set(), viewportWidth: 0, viewportHeight: 0, clearColor: [0,0,0,1],
  createShader(type) { const id = { type, source: "", compiled: false, error: "" }; this.shaders.set(id, id); return id; },
  shaderSource(shader, source) { shader.source = source; },
  compileShader(shader) { if (shader.source.includes("main()") && shader.source.includes("gl_Position")) shader.compiled = true; else { shader.compiled = false; shader.error = "Invalid shader source"; } },
  getShaderParameter(shader, pname) { if (pname === this.COMPILE_STATUS) return shader.compiled; return false; },
  getShaderInfoLog(shader) { return shader.error; },
  deleteShader(shader) { this.shaders.delete(shader); },
  createProgram() { const id = { shaders: [], linked: false, error: "", uniforms: new Map(), attributes: new Map() }; this.programs.set(id, id); return id; },
  attachShader(program, shader) { program.shaders.push(shader); },
  linkProgram(program) { const hasVertex = program.shaders.some(s => s.type === this.VERTEX_SHADER && s.compiled); const hasFragment = program.shaders.some(s => s.type === this.FRAGMENT_SHADER && s.compiled); if (hasVertex && hasFragment) { program.linked = true; program.uniforms.set("uModelViewProjection", { location: 0 }); program.uniforms.set("uModelView", { location: 1 }); program.uniforms.set("uNormalMatrix", { location: 2 }); program.uniforms.set("uLightDirection", { location: 3 }); program.uniforms.set("uMinValue", { location: 4 }); program.uniforms.set("uMaxValue", { location: 5 }); program.uniforms.set("uColorMin", { location: 6 }); program.uniforms.set("uColorMax", { location: 7 }); program.uniforms.set("uUseLighting", { location: 8 }); program.attributes.set("aPosition", { location: 0 }); program.attributes.set("aNormal", { location: 1 }); program.attributes.set("aValue", { location: 2 }); } else { program.linked = false; program.error = "Missing or invalid shaders"; } },
  getProgramParameter(program, pname) { if (pname === this.LINK_STATUS) return program.linked; return false; },
  getProgramInfoLog(program) { return program.error; },
  deleteProgram(program) { this.programs.delete(program); },
  useProgram(program) { this.currentProgram = program; },
  getUniformLocation(program, name) { return program.uniforms.get(name) || { location: -1 }; },
  uniformMatrix4fv(location, transpose, value) { if (this.currentProgram) this.currentProgram.lastUniformMatrix4fv = { location, value }; },
  uniformMatrix3fv(location, transpose, value) { if (this.currentProgram) this.currentProgram.lastUniformMatrix3fv = { location, value }; },
  uniform3fv(location, value) { if (this.currentProgram) this.currentProgram.lastUniform3fv = { location, value }; },
  uniform1f(location, value) { if (this.currentProgram) this.currentProgram.lastUniform1f = { location, value }; },
  uniform1i(location, value) { if (this.currentProgram) this.currentProgram.lastUniform1i = { location, value }; },
  createBuffer() { const id = { data: null, target: null }; this.buffers.set(id, id); return id; },
  bindBuffer(target, buffer) { if (target === this.ARRAY_BUFFER) this.boundArrayBuffer = buffer; if (target === this.ELEMENT_ARRAY_BUFFER) this.boundElementArrayBuffer = buffer; if (buffer) buffer.target = target; },
  bufferData(target, data, usage) { if (target === this.ARRAY_BUFFER && this.boundArrayBuffer) this.boundArrayBuffer.data = data; if (target === this.ELEMENT_ARRAY_BUFFER && this.boundElementArrayBuffer) this.boundElementArrayBuffer.data = data; },
  deleteBuffer(buffer) { this.buffers.delete(buffer); },
  getAttribLocation(program, name) { const attr = program.attributes.get(name); return attr ? attr.location : -1; },
  enableVertexAttribArray(location) { this.enabledAttributes.add(location); },
  vertexAttribPointer(location, size, type, normalized, stride, offset) { if (this.currentProgram) this.currentProgram.lastVertexAttribPointer = { location, size, type, stride, offset }; },
  drawElements(mode, count, type, offset) { this.lastDrawCall = { mode, count, type, offset }; },
  viewport(x, y, width, height) { this.viewportWidth = width; this.viewportHeight = height; },
  clear(mask) { this.lastClearMask = mask; },
  clearColor(r, g, b, a) { this.clearColor = [r, g, b, a]; },
  enable(cap) { this.enabledCaps = this.enabledCaps || new Set(); this.enabledCaps.add(cap); },
  depthFunc(func) { this.depthFunc = func; },
  cullFace(mode) { this.cullFaceMode = mode; },
  frontFace(mode) { this.frontFaceMode = mode; }
};

const canvas = {
  width: 400, height: 300, style: {}, parentElement: { appendChild: () => {} },
  _eventListeners: {},
  getContext(contextType) { if (contextType === "webgl2" || contextType === "webgl") return mockGL; if (contextType === "2d") return { clearRect: () => {}, fillRect: () => {}, strokeRect: () => {}, fillText: () => {}, strokeText: () => {}, font: "", fillStyle: "", strokeStyle: "", textAlign: "", textBaseline: "", createLinearGradient: () => ({ addColorStop: () => {} }), save: () => {}, restore: () => {} }; return null; },
  addEventListener(type, listener) { if (!this._eventListeners[type]) this._eventListeners[type] = []; this._eventListeners[type].push(listener); },
  removeEventListener(type, listener) { if (this._eventListeners[type]) { const idx = this._eventListeners[type].indexOf(listener); if (idx >= 0) this._eventListeners[type].splice(idx, 1); } }
};

global.document = { createElement: (tag) => { if (tag === "canvas") return { ...canvas, style: {}, width: 400, height: 300, getContext: canvas.getContext }; return { style: {} }; } };
global.window = {};
global.fetch = (url) => Promise.resolve({ ok: true, text: () => Promise.resolve("#version 300 es\nprecision highp float;\nattribute vec3 aPosition;\nattribute vec3 aNormal;\nattribute float aValue;\nuniform mat4 uModelViewProjection;\nuniform mat4 uModelView;\nuniform mat3 uNormalMatrix;\nuniform vec3 uLightDirection;\nuniform float uMinValue;\nuniform float uMaxValue;\nvarying vec3 vNormal;\nvarying vec3 vPosition;\nvarying float vValue;\nvarying float vIntensity;\nvoid main() {\n  vec4 mvPosition = uModelView * vec4(aPosition, 1.0);\n  gl_Position = uModelViewProjection * vec4(aPosition, 1.0);\n  vPosition = mvPosition.xyz;\n  vNormal = normalize(uNormalMatrix * aNormal);\n  vValue = aValue;\n  float diffuse = max(dot(vNormal, normalize(uLightDirection)), 0.0);\n  vIntensity = 0.3 + 0.7 * diffuse;\n}") });

const chart3dModule = await import("./public/charts/chart3d.js");
console.log("Module loaded");
const renderer = new chart3dModule.Chart3DRenderer(canvas);
console.log("Renderer created:", !!renderer.gl);
console.log("Test passed!");