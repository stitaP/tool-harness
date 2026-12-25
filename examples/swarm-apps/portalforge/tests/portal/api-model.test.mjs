// US0271: Tests for the normalized API model and diff algorithm.
// Run with: node --test tests/portal/api-model.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createApiModel,
  addOperation,
  addType,
  generateOperationId,
  generateTypeId,
  deepEqual,
  computeDiff,
  API_STYLES,
  isValidApiStyle,
} from '../../src/portal/api-model.mjs';

describe('API model creation', () => {
  it('createApiModel creates a model with default empty arrays', () => {
    const model = createApiModel('rest', { title: 'Test API' });
    assert.equal(model.style, 'rest');
    assert.equal(model.info.title, 'Test API');
    assert.deepEqual(model.operations, []);
    assert.deepEqual(model.types, []);
    assert.equal(model.auth, undefined);
    assert.deepEqual(model.servers, []);
  });

  it('createApiModel accepts all valid styles', () => {
    for (const style of API_STYLES) {
      const model = createApiModel(style, { title: 'Test' });
      assert.equal(model.style, style);
    }
  });
});

describe('operation and type management', () => {
  it('addOperation adds an operation to the model', () => {
    const model = createApiModel('rest', { title: 'Test' });
    const op = { id: 'get_users', method: 'GET', path: '/users', summary: 'Get users' };
    const updated = addOperation(model, op);
    assert.equal(updated.operations.length, 1);
    assert.equal(updated.operations[0].id, 'get_users');
    assert.equal(model.operations.length, 0, 'original model unchanged');
  });

  it('addType adds a type to the model', () => {
    const model = createApiModel('rest', { title: 'Test' });
    const type = { name: 'User', kind: 'schema', schema: { type: 'object' } };
    const updated = addType(model, type);
    assert.equal(updated.types.length, 1);
    assert.equal(updated.types[0].name, 'User');
  });
});

describe('ID generation', () => {
  it('generateOperationId creates consistent IDs from method and path', () => {
    const id1 = generateOperationId('GET', '/users');
    const id2 = generateOperationId('GET', '/users');
    assert.equal(id1, id2);
    assert.equal(id1, 'get_users');
  });

  it('generateTypeId returns the name as ID', () => {
    const id = generateTypeId('User');
    assert.equal(id, 'User');
  });
});

describe('deep equality', () => {
  it('returns true for identical objects', () => {
    const a = { x: 1, y: { z: 2 } };
    const b = { x: 1, y: { z: 2 } };
    assert.equal(deepEqual(a, b), true);
  });

  it('returns false for different objects', () => {
    const a = { x: 1, y: 2 };
    const b = { x: 1, y: 3 };
    assert.equal(deepEqual(a, b), false);
  });

  it('returns false for different key counts', () => {
    const a = { x: 1, y: 2 };
    const b = { x: 1, y: 2, z: 3 };
    assert.equal(deepEqual(a, b), false);
  });

  it('returns true for arrays that are deeply equal', () => {
    const a = { items: [1, 2, 3] };
    const b = { items: [1, 2, 3] };
    assert.equal(deepEqual(a, b), true);
  });
});

describe('computeDiff', () => {
  it('detects added operation', () => {
    const oldModel = createApiModel('rest', { title: 'Test' });
    oldModel.operations = [{ id: 'get_old', method: 'GET', path: '/old', summary: 'Old' }];
    
    const newModel = createApiModel('rest', { title: 'Test' });
    newModel.operations = [
      { id: 'get_old', method: 'GET', path: '/old', summary: 'Old' },
      { id: 'get_new', method: 'GET', path: '/new', summary: 'New' },
    ];
    
    const diff = computeDiff(oldModel, newModel);
    assert.equal(diff.addedOperations.length, 1);
    assert.equal(diff.addedOperations[0].id, 'get_new');
    assert.equal(diff.removedOperations.length, 0);
    assert.equal(diff.changedOperations.length, 0);
  });

  it('detects removed operation', () => {
    const oldModel = createApiModel('rest', { title: 'Test' });
    oldModel.operations = [
      { id: 'get_a', method: 'GET', path: '/a', summary: 'A' },
      { id: 'get_b', method: 'GET', path: '/b', summary: 'B' },
    ];
    
    const newModel = createApiModel('rest', { title: 'Test' });
    newModel.operations = [{ id: 'get_a', method: 'GET', path: '/a', summary: 'A' }];
    
    const diff = computeDiff(oldModel, newModel);
    assert.equal(diff.addedOperations.length, 0);
    assert.equal(diff.removedOperations.length, 1);
    assert.equal(diff.removedOperations[0].id, 'get_b');
  });

  it('detects changed operation', () => {
    const oldModel = createApiModel('rest', { title: 'Test' });
    oldModel.operations = [{ id: 'get_users', method: 'GET', path: '/users', summary: 'Get users' }];
    
    const newModel = createApiModel('rest', { title: 'Test' });
    newModel.operations = [{ id: 'get_users', method: 'GET', path: '/users', summary: 'Get all users' }];
    
    const diff = computeDiff(oldModel, newModel);
    assert.equal(diff.changedOperations.length, 1);
    assert.equal(diff.changedOperations[0].id, 'get_users');
    assert.equal(diff.changedOperations[0].old.summary, 'Get users');
    assert.equal(diff.changedOperations[0].new.summary, 'Get all users');
  });

  it('detects added type', () => {
    const oldModel = createApiModel('rest', { title: 'Test' });
    oldModel.types = [{ name: 'User', kind: 'schema', schema: { type: 'object' } }];
    
    const newModel = createApiModel('rest', { title: 'Test' });
    newModel.types = [
      { name: 'User', kind: 'schema', schema: { type: 'object' } },
      { name: 'Product', kind: 'schema', schema: { type: 'object' } },
    ];
    
    const diff = computeDiff(oldModel, newModel);
    assert.equal(diff.addedTypes.length, 1);
    assert.equal(diff.addedTypes[0].name, 'Product');
  });

  it('detects removed type', () => {
    const oldModel = createApiModel('rest', { title: 'Test' });
    oldModel.types = [
      { name: 'User', kind: 'schema', schema: { type: 'object' } },
      { name: 'Product', kind: 'schema', schema: { type: 'object' } },
    ];
    
    const newModel = createApiModel('rest', { title: 'Test' });
    newModel.types = [{ name: 'User', kind: 'schema', schema: { type: 'object' } }];
    
    const diff = computeDiff(oldModel, newModel);
    assert.equal(diff.removedTypes.length, 1);
    assert.equal(diff.removedTypes[0].name, 'Product');
  });

  it('detects changed type schema', () => {
    const oldModel = createApiModel('rest', { title: 'Test' });
    oldModel.types = [{ name: 'User', kind: 'schema', schema: { type: 'object', properties: { name: { type: 'string' } } } }];
    
    const newModel = createApiModel('rest', { title: 'Test' });
    newModel.types = [{ name: 'User', kind: 'schema', schema: { type: 'object', properties: { name: { type: 'string' }, email: { type: 'string' } } } }];
    
    const diff = computeDiff(oldModel, newModel);
    assert.equal(diff.changedTypes.length, 1);
    assert.equal(diff.changedTypes[0].name, 'User');
  });

  it('returns empty arrays when models are identical', () => {
    const model = createApiModel('rest', { title: 'Test' });
    model.operations = [{ id: 'get', method: 'GET', path: '/', summary: 'Get' }];
    model.types = [{ name: 'Item', kind: 'schema', schema: {} }];
    
    const diff = computeDiff(model, model);
    assert.equal(diff.addedOperations.length, 0);
    assert.equal(diff.removedOperations.length, 0);
    assert.equal(diff.changedOperations.length, 0);
    assert.equal(diff.addedTypes.length, 0);
    assert.equal(diff.removedTypes.length, 0);
    assert.equal(diff.changedTypes.length, 0);
  });
});

describe('style validation', () => {
  it('isValidApiStyle returns true for valid styles', () => {
    for (const style of API_STYLES) {
      assert.equal(isValidApiStyle(style), true);
    }
  });

  it('isValidApiStyle returns false for invalid styles', () => {
    assert.equal(isValidApiStyle('invalid'), false);
    assert.equal(isValidApiStyle('REST'), false);
    assert.equal(isValidApiStyle(''), false);
  });
});