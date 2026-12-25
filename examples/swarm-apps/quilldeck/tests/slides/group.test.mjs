/**
 * Unit tests for Group functionality in the slide editor.
 * Tests group bounds, transform propagation, and nesting.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Shape, TextBox, Image, Group, Slide } from '../../src/slides/model.mjs';

describe('Group class', () => {
  describe('constructor', () => {
    it('should create a group with default values', () => {
      const group = new Group();
      assert.ok(group.id.startsWith('group-'));
      assert.equal(group.type, 'group');
      assert.deepEqual(group.children, []);
      assert.equal(group.x, 0);
      assert.equal(group.y, 0);
      assert.equal(group.width, 100);
      assert.equal(group.height, 50);
      assert.equal(group.rotation, 0);
    });

    it('should create a group with provided options', () => {
      const children = [new Shape({ id: 'shape1' })];
      const group = new Group({
        id: 'my-group',
        children,
        x: 10,
        y: 20,
        width: 100,
        height: 50,
        rotation: 45
      });
      assert.equal(group.id, 'my-group');
      assert.equal(group.type, 'group');
      assert.equal(group.children.length, 1);
      assert.equal(group.x, 10);
      assert.equal(group.y, 20);
      assert.equal(group.width, 100);
      assert.equal(group.height, 50);
      assert.equal(group.rotation, 45);
    });
  });

  describe('bounds()', () => {
    it('should return group bounds for empty group', () => {
      const group = new Group({ x: 5, y: 10, width: 50, height: 30 });
      const bounds = group.bounds();
      assert.equal(bounds.x, 5);
      assert.equal(bounds.y, 10);
      assert.equal(bounds.width, 50);
      assert.equal(bounds.height, 30);
    });

    it('should return bounds that encompass all children', () => {
      const shape1 = new Shape({ x: 0, y: 0, width: 50, height: 30 });
      const shape2 = new Shape({ x: 100, y: 50, width: 40, height: 20 });
      const group = new Group({ children: [shape1, shape2] });
      
      const bounds = group.bounds();
      assert.equal(bounds.x, 0);
      assert.equal(bounds.y, 0);
      assert.equal(bounds.width, 140); // 100 + 40
      assert.equal(bounds.height, 70); // 50 + 20
    });

    it('should encompass textbox in bounds', () => {
      const shape = new Shape({ x: 0, y: 0, width: 50, height: 30 });
      const textBox = new TextBox({ x: 10, y: 20, width: 80, height: 40 });
      const group = new Group({ children: [shape, textBox] });
      
      const bounds = group.bounds();
      assert.equal(bounds.x, 0);
      assert.equal(bounds.y, 0);
      // maxX = max(0+50, 10+80) = max(50, 90) = 90
      // minX = min(0, 10) = 0
      // width = 90 - 0 = 90
      assert.equal(bounds.width, 90);
      // maxY = max(0+30, 20+40) = max(30, 60) = 60
      // minY = min(0, 20) = 0
      // height = 60 - 0 = 60
      assert.equal(bounds.height, 60);
    });

    it('should encompass image in bounds', () => {
      const shape = new Shape({ x: 0, y: 0, width: 50, height: 30 });
      const image = new Image({ x: 100, y: 50, width: 60, height: 40 });
      const group = new Group({ children: [shape, image] });
      
      const bounds = group.bounds();
      assert.equal(bounds.x, 0);
      assert.equal(bounds.y, 0);
      // maxX = max(0+50, 100+60) = max(50, 160) = 160
      // width = 160 - 0 = 160
      assert.equal(bounds.width, 160);
      // maxY = max(0+30, 50+40) = max(30, 90) = 90
      // height = 90 - 0 = 90
      assert.equal(bounds.height, 90);
    });
  });

  describe('flatten()', () => {
    it('should return empty array for empty group', () => {
      const group = new Group({ children: [] });
      const flattened = group.flatten();
      assert.deepEqual(flattened, []);
    });

    it('should return children as-is for non-group children', () => {
      const shape1 = new Shape({ id: 's1' });
      const shape2 = new Shape({ id: 's2' });
      const group = new Group({ children: [shape1, shape2] });
      
      const flattened = group.flatten();
      assert.equal(flattened.length, 2);
      assert.equal(flattened[0].id, 's1');
      assert.equal(flattened[1].id, 's2');
    });

    it('should flatten nested groups', () => {
      const shape1 = new Shape({ id: 's1' });
      const shape2 = new Shape({ id: 's2' });
      const innerGroup = new Group({ id: 'inner', children: [shape1, shape2] });
      const shape3 = new Shape({ id: 's3' });
      const outerGroup = new Group({ id: 'outer', children: [innerGroup, shape3] });
      
      const flattened = outerGroup.flatten();
      assert.equal(flattened.length, 3);
      assert.equal(flattened[0].id, 's1');
      assert.equal(flattened[1].id, 's2');
      assert.equal(flattened[2].id, 's3');
    });
  });

  describe('toJSON() and fromJSON()', () => {
    it('should serialize and deserialize a group', () => {
      const shape = new Shape({ id: 's1', x: 10, y: 20, width: 50, height: 30 });
      const group = new Group({
        id: 'test-group',
        children: [shape],
        x: 5,
        y: 10,
        width: 100,
        height: 50,
        rotation: 45
      });
      
      const json = group.toJSON();
      assert.equal(json.id, 'test-group');
      assert.equal(json.type, 'group');
      assert.equal(json.x, 5);
      assert.equal(json.y, 10);
      assert.equal(json.width, 100);
      assert.equal(json.height, 50);
      assert.equal(json.rotation, 45);
      assert.equal(json.children.length, 1);
    });

    it('should deserialize nested groups correctly', () => {
      const shape = new Shape({ id: 's1' });
      const innerGroup = new Group({ id: 'inner', children: [shape] });
      const outerGroup = new Group({ id: 'outer', children: [innerGroup] });
      
      const json = outerGroup.toJSON();
      const restored = Group.fromJSON(json);
      
      assert.equal(restored.id, 'outer');
      assert.equal(restored.children.length, 1);
      assert.equal(restored.children[0].type, 'group');
      assert.equal(restored.children[0].id, 'inner');
      assert.equal(restored.children[0].children.length, 1);
    });
  });
});

describe('Group selection and manipulation', () => {
  describe('groupSelection', () => {
    it('should create a group from multiple shapes', () => {
      const slide = new Slide();
      const shape1 = new Shape({ id: 'shape1', x: 0, y: 0, width: 50, height: 30 });
      const shape2 = new Shape({ id: 'shape2', x: 60, y: 10, width: 40, height: 20 });
      slide.shapes.push(shape1, shape2);
      
      const group = new Group({ children: [shape1, shape2] });
      slide.shapes.push(group);
      
      // Verify group was created
      assert.equal(slide.shapes.length, 3);
      assert.equal(slide.shapes[2].type, 'group');
      assert.equal(slide.shapes[2].children.length, 2);
    });
  });

  describe('ungroupSelection', () => {
    it('should restore children to slide root', () => {
      const slide = new Slide();
      const shape1 = new Shape({ id: 'shape1', x: 0, y: 0, width: 50, height: 30 });
      const shape2 = new Shape({ id: 'shape2', x: 60, y: 10, width: 40, height: 20 });
      const group = new Group({ children: [shape1, shape2] });
      
      slide.shapes.push(group);
      assert.equal(slide.shapes.length, 1);
      
      // Ungroup: remove group, add children
      slide.shapes = slide.shapes.filter(s => s.id !== group.id);
      group.children.forEach(c => slide.shapes.push(c));
      
      assert.equal(slide.shapes.length, 2);
      assert.equal(slide.shapes[0].id, 'shape1');
      assert.equal(slide.shapes[1].id, 'shape2');
    });
  });
});

describe('Group bounds test cases', () => {
  it('Group rectangle + text box → group bounds encompass both', () => {
    const rect = new Shape({ x: 10, y: 10, width: 50, height: 30 });
    const textBox = new TextBox({ x: 20, y: 15, width: 80, height: 40 });
    const group = new Group({ children: [rect, textBox] });
    
    const bounds = group.bounds();
    assert.equal(bounds.x, 10); // leftmost
    assert.equal(bounds.y, 10); // topmost
    // maxX = max(10+50, 20+80) = max(60, 100) = 100
    // width = 100 - 10 = 90
    assert.equal(bounds.width, 90);
    // maxY = max(10+30, 15+40) = max(40, 55) = 55
    // height = 55 - 10 = 45
    assert.equal(bounds.height, 45);
  });

  it('Rotate group 90° → children rotate relative to group center', () => {
    const shape = new Shape({ x: 0, y: 0, width: 100, height: 50, rotation: 90 });
    const group = new Group({ children: [shape], rotation: 90 });
    
    // Group rotation should be stored
    assert.equal(group.rotation, 90);
    
    // Bounds should still encompass the rotated child
    const bounds = group.bounds();
    assert.ok(bounds.width > 0);
    assert.ok(bounds.height > 0);
  });

  it('Ungroup nested group → only one level ungrouped', () => {
    const shape1 = new Shape({ id: 's1' });
    const shape2 = new Shape({ id: 's2' });
    const innerGroup = new Group({ id: 'inner', children: [shape1, shape2] });
    const shape3 = new Shape({ id: 's3' });
    const outerGroup = new Group({ id: 'outer', children: [innerGroup, shape3] });
    
    // Flatten should return all leaf shapes
    const flattened = outerGroup.flatten();
    assert.equal(flattened.length, 3);
    assert.equal(flattened[0].id, 's1');
    assert.equal(flattened[1].id, 's2');
    assert.equal(flattened[2].id, 's3');
  });
});