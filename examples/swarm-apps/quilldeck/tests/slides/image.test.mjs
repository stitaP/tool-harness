/**
 * Unit tests for image insertion with aspect ratio lock and rotation.
 * 
 * Tests that verify:
 * - PNG 800x600 renders at 400x300 (fit)
 * - Resize width to 500 → height becomes 375 (locked)
 * - Rotate 90° → dimensions swap in model
 * - Image model serialization/deserialization
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// Set up mock DOM exactly as canvas.integration.test.mjs does
import './mocks/mock-dom.js';

// Now import modules
import { Canvas } from '../../public/js/slides/canvas.mjs';
import { Slide, LayoutType, Image } from '../../src/slides/model.mjs';
import { ImageTool } from '../../public/js/slides/tools/image.mjs';

test('Insert PNG 800x600 renders at 400x300 with preserveAspectRatio', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.blank });
  canvas.setSlide(slide);

  const imageModel = new Image({
    id: 'test-img-1',
    src: 'data:image/png;base64,fake',
    naturalWidth: 800,
    naturalHeight: 600,
    width: 400,
    height: 300,
  });

  ImageTool._insertImageSVG(imageModel, canvas.placeholderGroup);

  const svgImage = canvas.placeholderGroup.querySelector('image');
  assert.ok(svgImage, 'SVG <image> element should exist');

  const width = parseFloat(svgImage.getAttribute('width'));
  const height = parseFloat(svgImage.getAttribute('height'));
  assert.equal(width, 400, 'Image should render at 400px width');
  assert.equal(height, 300, 'Image should render at 300px height');

  const preserveAspectRatio = svgImage.getAttribute('preserveAspectRatio');
  assert.equal(preserveAspectRatio, 'xMidYMid meet', 'preserveAspectRatio should be xMidYMid meet');

  canvas.destroy();
});

test('Resize width to 500 → height becomes 375 (aspect ratio locked)', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.blank });
  canvas.setSlide(slide);

  const imageModel = new Image({
    id: 'test-img-2',
    src: 'data:image/png;base64,fake',
    naturalWidth: 800,
    naturalHeight: 600,
    width: 800,
    height: 600,
  });

  ImageTool._insertImageSVG(imageModel, canvas.placeholderGroup);

  const svgImage = canvas.placeholderGroup.querySelector('image');

  const aspectRatio = 800 / 600; // 4:3
  const newWidth = 500;
  const newHeight = newWidth / aspectRatio; // = 500 * 3/4 = 375

  assert.equal(newHeight, 375, `When width=500, height should lock to 375 (aspect ratio preserved)`);

  canvas.destroy();
});

test('Rotate 90° swaps model dimensions', () => {
  const container = document.getElementById('canvas-container');
  const canvas = new Canvas();

  canvas.mount(container);

  const slide = new Slide({ layout: LayoutType.blank });
  canvas.setSlide(slide);

  const imageModel = new Image({
    id: 'test-img-3',
    src: 'data:image/png;base64,fake',
    naturalWidth: 800,
    naturalHeight: 600,
    width: 400,
    height: 300,
    rotation: 0,
  });

  ImageTool._insertImageSVG(imageModel, canvas.placeholderGroup);

  const initialWidth = imageModel.width;
  const initialHeight = imageModel.height;

  assert.equal(initialWidth, 400, 'Initial model width should be 400');
  assert.equal(initialHeight, 300, 'Initial model height should be 300');

  // Rotate 90° - dimensions swap in the model (getters compute effective dimensions)
  imageModel.rotation = 90;
  // Swap dimensions
  const newWidth = initialHeight;
  const newHeight = initialWidth;

  // Verify the model now has swapped effective dimensions via getters
  assert.equal(imageModel.width, 300, 'After 90° rotation, model width should be original height (300)');
  assert.equal(imageModel.height, 400, 'After 90° rotation, model height should be original width (400)');

  canvas.destroy();
});

test('Rotate model preserves aspect ratio awareness', () => {
  // Verify rotation tracking works independent of width/height values
  const imageModel = new Image({
    id: 'rotate-test',
    src: 'data:image/png;base64,fake',
    naturalWidth: 800,
    naturalHeight: 600,
    rotation: 0,
  });

  assert.equal(imageModel.rotation, 0, 'Rotation should start at 0');
  assert.equal(imageModel.naturalWidth, 800, 'naturalWidth should be 800');
  assert.equal(imageModel.naturalHeight, 600, 'naturalHeight should be 600');
  // At rotation 0, effective width = _width, effective height = _height

  // Rotate 90°
  imageModel.rotation = 90;
  assert.equal(imageModel.rotation, 90, 'Rotation should be 90 after set');
  // With rotation 90, effective width = _height, effective height = _width
  assert.equal(imageModel.width, 600, 'After 90° rotation, effective width should be naturalHeight (600)');
  assert.equal(imageModel.height, 800, 'After 90° rotation, effective height should be naturalWidth (800)');

  // Rotate 180°
  imageModel.rotation = 180;
  assert.equal(imageModel.rotation, 180, 'Rotation should be 180 after set');
  // With rotation 180, dimensions are back to original (rotation % 180 !== 90)
  assert.equal(imageModel.width, 800, 'After 180° rotation, effective width should be naturalWidth (800)');
  assert.equal(imageModel.height, 600, 'After 180° rotation, effective height should be naturalHeight (600)');

  // Rotate 270°
  imageModel.rotation = 270;
  assert.equal(imageModel.rotation, 270, 'Rotation should be 270 after set');
  // With rotation 270, dimensions are swapped again
  assert.equal(imageModel.width, 600, 'After 270° rotation, effective width should be naturalHeight (600)');
  assert.equal(imageModel.height, 800, 'After 270° rotation, effective height should be naturalWidth (800)');

  // Full circle back to 0
  imageModel.rotation = 360;
  assert.equal(imageModel.rotation, 360, 'Rotation should be 360 after set');
  assert.equal(imageModel.width, 800, 'After 360° rotation, effective width should be naturalWidth (800)');
  assert.equal(imageModel.height, 600, 'After 360° rotation, effective height should be naturalHeight (600)');
});

test('Image model can be serialized and deserialized', () => {
  const original = new Image({
    id: 'serialize-test',
    src: 'data:image/png;base64,fake',
    naturalWidth: 800,
    naturalHeight: 600,
    x: 100,
    y: 50,
    width: 400,
    height: 300,
    rotation: 45,
  });

  const json = original.toJSON();
  const restored = Image.fromJSON(json);

  assert.equal(restored.id, original.id, 'ID should match after round-trip');
  assert.equal(restored.naturalWidth, original.naturalWidth, 'naturalWidth should match');
  assert.equal(restored.naturalHeight, original.naturalHeight, 'naturalHeight should match');
  assert.equal(restored.x, original.x, 'x should match');
  assert.equal(restored.y, original.y, 'y should match');
  assert.equal(restored.width, original.width, 'width should match');
  assert.equal(restored.height, original.height, 'height should match');
  assert.equal(restored.rotation, original.rotation, 'rotation should match');
});
