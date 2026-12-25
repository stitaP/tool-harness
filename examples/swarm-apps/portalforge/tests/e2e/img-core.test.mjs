// US0333: Img core e2e — deterministic capture fixture and arrow layer model.
// Box, badges, blur, export, library search, and used-in links are deferred.
import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { dirname } from 'node:path';
import { createCanvasEditor } from '../../public/img/canvas-editor.mjs';
import { cleanupTempDir, makeTestImage } from '../harness/test-utils.mjs';

const tempDirs = [];
after(async () => {
  await Promise.all(tempDirs.map((dir) => cleanupTempDir(dir)));
});

function pngDimensions(bytes) {
  assert.ok(bytes.length >= 24, 'PNG contains its signature and IHDR header');
  assert.deepEqual(
    bytes.subarray(0, 8),
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    'capture fixture is a PNG',
  );
  assert.equal(bytes.toString('ascii', 12, 16), 'IHDR');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function fakeCanvas() {
  const context = {
    clearRect() {}, save() {}, restore() {}, setLineDash() {},
    strokeRect() {}, fillRect() {},
  };
  return {
    dataset: {},
    width: 0,
    height: 0,
    ownerDocument: { addEventListener() {} },
    getContext: (kind) => (kind === '2d' ? context : null),
    addEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  };
}

describe('US0333 Img capture and arrow annotation', () => {
  test('creates a test image programmatically and verifies PNG buffer dimensions', async () => {
    const image = await makeTestImage();
    tempDirs.push(dirname(image.path));

    assert.equal(image.mime, 'image/png');
    assert.ok(Buffer.isBuffer(image.bytes));
    assert.deepEqual(pngDimensions(image.bytes), { width: 1, height: 1 });
  });

  test('editor adds an arrow layer with exact start and end coordinates', () => {
    const editor = createCanvasEditor(fakeCanvas());
    const arrow = {
      id: 'img-e2e-arrow',
      type: 'arrow',
      start: { x: 10, y: 10 },
      end: { x: 100, y: 100 },
      style: { stroke: '#ef4444', width: 2 },
      geometry: { x: 10, y: 10, w: 90, h: 90 },
      visible: true,
      locked: false,
    };

    editor.addLayer(arrow);
    const layerJson = JSON.parse(JSON.stringify(editor.layers));

    assert.equal(layerJson.length, 1);
    assert.equal(layerJson[0].type, 'arrow');
    assert.deepEqual(layerJson[0].start, { x: 10, y: 10 });
    assert.deepEqual(layerJson[0].end, { x: 100, y: 100 });
    assert.equal(layerJson[0].zIndex, 0);
    assert.equal(editor.selectedId, 'img-e2e-arrow');
  });
});
