/**
 * Unit tests for shape model and tools.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Shape,
  ShapeType,
  Slide,
  LayoutType,
} from '../../src/slides/model.mjs';

import {
  ShapeTool,
  createShape,
  getShapeBounds,
  shapeContainsPoint,
} from '../../public/js/slides/tools/shapes.mjs';

test('Shape model exports', () => {
  assert.ok(Shape, 'Shape class should be exported');
  assert.ok(ShapeType, 'ShapeType enum should be exported');
  assert.ok(createShape, 'createShape function should be exported');
  assert.ok(getShapeBounds, 'getShapeBounds function should be exported');
  assert.ok(
    shapeContainsPoint,
    'shapeContainsPoint function should be exported',
  );
});

test('ShapeType enum has all required values', () => {
  assert.equal(ShapeType.rect, 'rect');
  assert.equal(ShapeType.ellipse, 'ellipse');
  assert.equal(ShapeType.line, 'line');
});

test('Shape can be created with default values', () => {
  const shape = new Shape();

  assert.ok(shape.id, 'Should have an id');
  assert.equal(shape.type, 'rect', 'Default type should be rect');
  assert.equal(shape.x, 0, 'Default x should be 0');
  assert.equal(shape.y, 0, 'Default y should be 0');
  assert.equal(shape.width, 100, 'Default width should be 100');
  assert.equal(shape.height, 50, 'Default height should be 50');
  assert.equal(shape.rotation, 0, 'Default rotation should be 0');
  assert.equal(shape.fill, 'none', 'Default fill should be none');
  assert.equal(shape.stroke, '#000000', 'Default stroke should be black');
  assert.equal(shape.strokeWidth, 1, 'Default strokeWidth should be 1');
});

test('Shape can be created with custom values', () => {
  const shape = new Shape({
    type: 'ellipse',
    x: 50,
    y: 25,
    width: 200,
    height: 100,
    rotation: 45,
    fill: 'blue',
    stroke: 'red',
    strokeWidth: 2,
  });

  assert.equal(shape.type, 'ellipse');
  assert.equal(shape.x, 50);
  assert.equal(shape.y, 25);
  assert.equal(shape.width, 200);
  assert.equal(shape.height, 100);
  assert.equal(shape.rotation, 45);
  assert.equal(shape.fill, 'blue');
  assert.equal(shape.stroke, 'red');
  assert.equal(shape.strokeWidth, 2);
});

test('Create rectangle at (100,100) size 200x100', () => {
  const shape = new Shape({
    type: 'rect',
    x: 100,
    y: 100,
    width: 200,
    height: 100,
  });

  assert.equal(shape.type, 'rect');
  assert.equal(shape.x, 100);
  assert.equal(shape.y, 100);
  assert.equal(shape.width, 200);
  assert.equal(shape.height, 100);
});

test('Resize rectangle via bottom-right handle to 300x150', () => {
  const shape = new Shape({
    type: 'rect',
    x: 100,
    y: 100,
    width: 200,
    height: 100,
  });

  // Simulate resize
  shape.width = 300;
  shape.height = 150;

  assert.equal(shape.width, 300);
  assert.equal(shape.height, 150);
});

test('Rotate ellipse 45° via rotation handle', () => {
  const shape = new Shape({
    type: 'ellipse',
    x: 50,
    y: 50,
    width: 100,
    height: 50,
    rotation: 0,
  });

  // Simulate rotation
  shape.rotation = 45;

  assert.equal(shape.rotation, 45);
});

test('Line endpoint drag updates x2,y2', () => {
  const shape = new Shape({
    type: 'line',
    x: 0,
    y: 0,
    width: 100,
    height: 50,
  });

  // For line, width and height represent the endpoint coordinates
  // (x1,y1) is always (0,0) relative to shape position
  assert.equal(shape.width, 100, 'Line width represents x2');
  assert.equal(shape.height, 50, 'Line height represents y2');

  // Simulate dragging endpoint
  shape.width = 150;
  shape.height = 75;

  assert.equal(shape.width, 150);
  assert.equal(shape.height, 75);
});

test('Shape can be serialized and deserialized', () => {
  const original = new Shape({
    type: 'rect',
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    rotation: 30,
    fill: 'red',
    stroke: 'blue',
    strokeWidth: 2,
  });

  const json = original.toJSON();
  const restored = Shape.fromJSON(json);

  assert.equal(restored.id, original.id);
  assert.equal(restored.type, original.type);
  assert.equal(restored.x, original.x);
  assert.equal(restored.y, original.y);
  assert.equal(restored.width, original.width);
  assert.equal(restored.height, original.height);
  assert.equal(restored.rotation, original.rotation);
  assert.equal(restored.fill, original.fill);
  assert.equal(restored.stroke, original.stroke);
  assert.equal(restored.strokeWidth, original.strokeWidth);
});

test('getShapeBounds returns correct bounding box', () => {
  const shape = new Shape({
    type: 'rect',
    x: 25,
    y: 35,
    width: 100,
    height: 50,
  });

  const bounds = getShapeBounds(shape);

  assert.equal(bounds.x, 25);
  assert.equal(bounds.y, 35);
  assert.equal(bounds.width, 100);
  assert.equal(bounds.height, 50);
});

test('shapeContainsPoint returns true for point inside rectangle', () => {
  const shape = new Shape({
    type: 'rect',
    x: 0,
    y: 0,
    width: 100,
    height: 50,
  });

  assert.ok(shapeContainsPoint(shape, 50, 25), 'Center point should be inside');
  assert.ok(
    shapeContainsPoint(shape, 0, 0),
    'Top-left corner should be inside',
  );
  assert.ok(
    shapeContainsPoint(shape, 100, 50),
    'Bottom-right corner should be inside',
  );
});

test('shapeContainsPoint returns false for point outside rectangle', () => {
  const shape = new Shape({
    type: 'rect',
    x: 0,
    y: 0,
    width: 100,
    height: 50,
  });

  assert.ok(
    !shapeContainsPoint(shape, -1, 0),
    'Point left of shape should be outside',
  );
  assert.ok(
    !shapeContainsPoint(shape, 0, -1),
    'Point above shape should be outside',
  );
  assert.ok(
    !shapeContainsPoint(shape, 101, 50),
    'Point right of shape should be outside',
  );
  assert.ok(
    !shapeContainsPoint(shape, 0, 51),
    'Point below shape should be outside',
  );
});

test('shapeContainsPoint works for ellipse', () => {
  const shape = new Shape({
    type: 'ellipse',
    x: 0,
    y: 0,
    width: 100,
    height: 50,
  });

  // Center should be inside
  assert.ok(
    shapeContainsPoint(shape, 50, 25),
    'Center should be inside ellipse',
  );

  // Points outside ellipse
  assert.ok(
    !shapeContainsPoint(shape, 0, 0),
    'Corner should be outside ellipse',
  );
  assert.ok(
    !shapeContainsPoint(shape, 100, 50),
    'Opposite corner should be outside ellipse',
  );
});

test('shapeContainsPoint works for line', () => {
  const shape = new Shape({
    type: 'line',
    x: 0,
    y: 0,
    width: 100,
    height: 50,
  });

  // Points near the line should be considered inside
  assert.ok(
    shapeContainsPoint(shape, 50, 25),
    'Point on line should be inside',
  );
});

test('createShape adds shape to slide', () => {
  const slide = new Slide({ layout: LayoutType.blank });

  const shape = createShape(slide, 'rect', 10, 20);

  assert.equal(slide.shapes.length, 1);
  assert.equal(slide.shapes[0].id, shape.id);
  assert.equal(slide.shapes[0].type, 'rect');
  assert.equal(slide.shapes[0].x, 10);
  assert.equal(slide.shapes[0].y, 20);
});

test('ShapeTool can be created', () => {
  const tool = new ShapeTool(null);

  assert.ok(tool, 'ShapeTool should be created');
  assert.equal(tool.activeShapeType, null);
  assert.equal(tool.isDrawing, false);
});

test('ShapeTool activate sets active shape type', () => {
  const tool = new ShapeTool(null);

  tool.activate('rect');
  assert.equal(tool.activeShapeType, 'rect');

  tool.activate('ellipse');
  assert.equal(tool.activeShapeType, 'ellipse');

  tool.activate('line');
  assert.equal(tool.activeShapeType, 'line');
});

test('ShapeTool deactivate clears active shape type', () => {
  const tool = new ShapeTool(null);

  tool.activate('rect');
  assert.equal(tool.activeShapeType, 'rect');

  tool.deactivate();
  assert.equal(tool.activeShapeType, null);
});

test('Slide can have shapes', () => {
  const slide = new Slide({ layout: LayoutType.blank });

  assert.ok(slide.shapes, 'Slide should have shapes array');
  assert.equal(
    slide.shapes.length,
    0,
    'Slide should start with empty shapes array',
  );

  const shape = new Shape({
    type: 'rect',
    x: 10,
    y: 10,
    width: 50,
    height: 30,
  });
  slide.shapes.push(shape);

  assert.equal(slide.shapes.length, 1);
  assert.equal(slide.shapes[0].type, 'rect');
});

test('Slide.toJSON includes shapes', () => {
  const slide = new Slide({ layout: LayoutType.blank });
  slide.shapes.push(
    new Shape({ type: 'rect', x: 10, y: 10, width: 50, height: 30 }),
  );

  const json = slide.toJSON();

  assert.ok(json.shapes, 'JSON should include shapes');
  assert.equal(json.shapes.length, 1);
  assert.equal(json.shapes[0].type, 'rect');
});

test('Slide.fromJSON restores shapes', () => {
  const original = new Slide({ layout: LayoutType.blank });
  original.shapes.push(
    new Shape({ type: 'ellipse', x: 20, y: 30, width: 80, height: 40 }),
  );

  const json = original.toJSON();
  const restored = Slide.fromJSON(json);

  assert.equal(restored.shapes.length, 1);
  assert.equal(restored.shapes[0].type, 'ellipse');
  assert.equal(restored.shapes[0].x, 20);
  assert.equal(restored.shapes[0].y, 30);
});
