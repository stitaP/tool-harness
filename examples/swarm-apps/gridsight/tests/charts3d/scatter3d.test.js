// US0057: 3D scatter chart (WebGL points). Pure buffer/matrix code tested directly; the WebGL class tested with a
// recording fake context (no GPU in node).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Scatter3D, buildPointBuffers, hexToRgb, toUnit, project, mat4Multiply, mat4Perspective, mat4LookAt,
  defaultViewMatrix, visibleIndices, DEFAULT_PALETTE, VERTEX_SHADER,
} from '../../src/charts3d/Scatter3D.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

function fakeGl(width = 800, height = 600) {
  const calls = [];
  const rec = (name) => (...args) => { calls.push([name, ...args]); return { name }; };
  return {
    calls, drawingBufferWidth: width, drawingBufferHeight: height,
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4, ARRAY_BUFFER: 5, STATIC_DRAW: 6,
    FLOAT: 7, POINTS: 0, DEPTH_TEST: 8, COLOR_BUFFER_BIT: 16, DEPTH_BUFFER_BIT: 32,
    createShader: rec('createShader'), shaderSource: rec('shaderSource'), compileShader: rec('compileShader'),
    getShaderParameter: () => true, getShaderInfoLog: () => '', createProgram: rec('createProgram'),
    attachShader: rec('attachShader'), linkProgram: rec('linkProgram'), getProgramParameter: () => true,
    getProgramInfoLog: () => '', getAttribLocation: (_p, n) => ({ aPosition: 0, aColor: 1, aSize: 2 })[n],
    getUniformLocation: (_p, n) => n, createBuffer: rec('createBuffer'), bindBuffer: rec('bindBuffer'),
    bufferData: rec('bufferData'), viewport: rec('viewport'), clearColor: rec('clearColor'), enable: rec('enable'),
    clear: rec('clear'), useProgram: rec('useProgram'), uniformMatrix4fv: rec('uniformMatrix4fv'), uniform1f: rec('uniform1f'),
    enableVertexAttribArray: rec('enableVertexAttribArray'), vertexAttribPointer: rec('vertexAttribPointer'),
    drawArrays: rec('drawArrays'), deleteBuffer: rec('deleteBuffer'), deleteProgram: rec('deleteProgram'),
  };
}

test('100 random points map exactly into the unit cube and to clip space', () => {
  const r = rng(7);
  const rows = Array.from({ length: 100 }, () => ({ x: r() * 50 - 10, y: r() * 1000, z: -r() * 3 }));
  const b = buildPointBuffers(rows, { x: 'x', y: 'y', z: 'z' });
  assert.equal(b.count, 100);
  for (let i = 0; i < 100; i++) {
    for (const [k, ax] of [[0, 'x'], [1, 'y'], [2, 'z']]) {
      const want = toUnit(rows[i][ax], b.bounds[ax].min, b.bounds[ax].max);
      assert.ok(Math.abs(b.positions[i * 3 + k] - want) < 1e-6, `point ${i} ${ax}`);
      assert.ok(b.positions[i * 3 + k] >= -1 - 1e-6 && b.positions[i * 3 + k] <= 1 + 1e-6);
    }
  }
  // the extremes of each axis land on the cube faces
  const xs = [...b.positions].filter((_, i) => i % 3 === 0);
  assert.ok(Math.abs(Math.min(...xs) + 1) < 1e-6 && Math.abs(Math.max(...xs) - 1) < 1e-6);

  // with the default camera every point of the cube is in front of the camera and inside the view volume
  const mvp = mat4Multiply(mat4Perspective(Math.PI / 4, 4 / 3, 0.1, 100), defaultViewMatrix());
  assert.equal(visibleIndices(b.positions, mvp).length, 100);
  for (let i = 0; i < 100; i++) {
    const [x, y, z, w] = project(mvp, b.positions[i * 3], b.positions[i * 3 + 1], b.positions[i * 3 + 2]);
    assert.ok(w > 0 && Math.abs(x / w) <= 1 && Math.abs(y / w) <= 1 && Math.abs(z / w) <= 1, `point ${i} in clip space`);
  }
});

test('projection: the cube centre lands in the middle of the screen; a point behind the camera is culled', () => {
  const view = mat4LookAt([0, 0, 5], [0, 0, 0], [0, 1, 0]);
  const mvp = mat4Multiply(mat4Perspective(Math.PI / 2, 1, 0.1, 100), view);
  const [x, y, , w] = project(mvp, 0, 0, 0);
  assert.ok(Math.abs(x / w) < 1e-6 && Math.abs(y / w) < 1e-6);
  // right of centre projects to the right half, up projects to the top half
  const [rx, , , rw] = project(mvp, 1, 0, 0); assert.ok(rx / rw > 0);
  const [, uy, , uw] = project(mvp, 0, 1, 0); assert.ok(uy / uw > 0);
  // fov 90°, distance 5: x = 5 is exactly on the right edge
  const [ex, , , ew] = project(mvp, 5, 0, 0); assert.ok(Math.abs(ex / ew - 1) < 1e-5);
  assert.deepEqual(visibleIndices(new Float32Array([0, 0, 0, 0, 0, 10, 30, 0, 0]), mvp), [0]);
});

test('10,000 points: buffers built fast and drawn with a single drawArrays(POINTS)', () => {
  const r = rng(1);
  const rows = Array.from({ length: 10_000 }, (_, i) => [r(), r(), r(), i % 5, r() * 100]);
  const t0 = performance.now();
  const gl = fakeGl();
  const chart = new Scatter3D(null, { gl });
  const data = chart.setData(rows, { x: 0, y: 1, z: 2, color: (row) => `segment ${row[3]}`, size: 4 });
  const n = chart.render();
  const ms = performance.now() - t0;
  assert.equal(data.count, 10_000);
  assert.equal(n, 10_000);
  assert.equal(data.positions.length, 30_000);
  assert.equal(data.colors.length, 30_000);
  assert.equal(data.sizes.length, 10_000);
  const draws = gl.calls.filter((c) => c[0] === 'drawArrays');
  assert.deepEqual(draws, [['drawArrays', 0, 0, 10_000]], 'one draw call of 10,000 points');
  assert.equal(gl.calls.filter((c) => c[0] === 'bufferData').length, 3, 'data uploaded once, not per frame');
  // CPU work per frame must leave room for 60 fps (16.7 ms); building the buffers happens once on setData
  const f0 = performance.now(); for (let i = 0; i < 60; i++) chart.render(); const perFrame = (performance.now() - f0) / 60;
  assert.ok(perFrame < 2, `render() CPU time per frame ${perFrame.toFixed(3)} ms`);
  assert.ok(ms < 500, `setup + first frame took ${ms.toFixed(1)} ms`);
  assert.equal(gl.calls.filter((c) => c[0] === 'bufferData').length, 3, 'rendering frames uploads nothing');
});

test('per-point colour from categorical data uses the palette, one colour per category', () => {
  const rows = [{ x: 0, y: 0, z: 0, g: 'north' }, { x: 1, y: 1, z: 1, g: 'south' }, { x: 2, y: 2, z: 2, g: 'north' }, { x: 3, y: 3, z: 3, g: 'east' }];
  const b = buildPointBuffers(rows, { x: 'x', y: 'y', z: 'z', color: 'g' });
  const col = (i) => [...b.colors.slice(i * 3, i * 3 + 3)].map((v) => +v.toFixed(4));
  const pal = (k) => hexToRgb(DEFAULT_PALETTE[k]).map((v) => +v.toFixed(4));
  assert.deepEqual([...b.categories.keys()], ['north', 'south', 'east']);
  assert.deepEqual(col(0), pal(0));
  assert.deepEqual(col(1), pal(1));
  assert.deepEqual(col(2), pal(0), 'same category, same colour');
  assert.deepEqual(col(3), pal(2));
});

test('per-point colour from a numeric field is a ramp from colorMin to colorMax', () => {
  const rows = [0, 5, 10].map((v) => ({ x: v, y: v, z: v, t: v }));
  const b = buildPointBuffers(rows, { x: 'x', y: 'y', z: 'z', color: 't' }, { colorMin: '#000000', colorMax: '#ffffff' });
  assert.deepEqual([...b.colors].map((v) => +v.toFixed(3)), [0, 0, 0, 0.5, 0.5, 0.5, 1, 1, 1]);
});

test('per-point size from a continuous variable spans minSize..maxSize', () => {
  const rows = [10, 20, 30, 40].map((v, i) => ({ x: i, y: i, z: i, s: v }));
  const b = buildPointBuffers(rows, { x: 'x', y: 'y', z: 'z', size: 's' }, { minSize: 2, maxSize: 20 });
  assert.deepEqual([...b.sizes], [2, 8, 14, 20]);
  const flat = buildPointBuffers(rows, { x: 'x', y: 'y', z: 'z' }, { size: 7 });
  assert.deepEqual([...flat.sizes], [7, 7, 7, 7]);
  assert.match(VERTEX_SHADER, /gl_PointSize\s*=\s*aSize/);
});

test('rows with missing or non-numeric coordinates are skipped, a flat axis maps to 0', () => {
  const b = buildPointBuffers([{ x: 1, y: 2, z: 3 }, { x: 'n/a', y: 1, z: 1 }, { x: 2, y: 2 }, { x: 3, y: 2, z: 3 }], { x: 'x', y: 'y', z: 'z' });
  assert.equal(b.count, 2);
  assert.equal(b.skipped, 2);
  assert.equal(b.positions[1], 0); // y is 2 for both points
});

test('uses the Chart3DInteraction camera when one is given (rotate / zoom / pan)', () => {
  const gl = fakeGl(400, 400);
  const view = mat4LookAt([0, 0, 10], [0, 0, 0], [0, 1, 0]);
  const chart = new Scatter3D(null, { gl, interaction: { getViewMatrix: () => view } });
  chart.setData([{ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }], { x: 'x', y: 'y', z: 'z' });
  chart.render();
  const sent = gl.calls.find((c) => c[0] === 'uniformMatrix4fv')[3];
  assert.deepEqual([...sent], [...mat4Multiply(mat4Perspective(Math.PI / 4, 1, 0.1, 100), view)]);
  assert.equal(chart.visible().length, 2);
  chart.destroy();
  assert.equal(gl.calls.filter((c) => c[0] === 'deleteBuffer').length, 3);
});

test('an empty chart clears and draws nothing', () => {
  const gl = fakeGl();
  const chart = new Scatter3D(null, { gl });
  chart.setData([], { x: 'x', y: 'y', z: 'z' });
  assert.equal(chart.render(), 0);
  assert.equal(gl.calls.filter((c) => c[0] === 'drawArrays').length, 0);
});
