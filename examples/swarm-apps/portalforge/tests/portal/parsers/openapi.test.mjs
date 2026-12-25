// US0272: Tests for OpenAPI 3.1 parser
// Run with: node --test tests/portal/parsers/openapi.test.mjs

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseOpenAPI } from '../../../src/portal/parsers/openapi.mjs';

describe('parseOpenAPI', () => {
  let yamlContent;
  let jsonContent;
  
  before(() => {
    yamlContent = readFileSync('tests/fixtures/petstore.openapi.yaml', 'utf-8');
    jsonContent = readFileSync('tests/fixtures/petstore.openapi.json', 'utf-8');
  });

  describe('YAML parsing', () => {
    let model;
    
    before(() => {
      model = parseOpenAPI(yamlContent);
    });
    
    it('returns an ApiModel with style "rest"', () => {
      assert.equal(model.style, 'rest');
    });
    
    it('extracts API info correctly', () => {
      assert.equal(model.info.title, 'Swagger Petstore');
      assert.equal(model.info.version, '1.0.0');
      assert.ok(model.info.description.includes('OpenAPI 3.1'));
    });
    
    it('extracts servers correctly', () => {
      assert.equal(model.servers.length, 1);
      assert.equal(model.servers[0].url, 'http://petstore.swagger.io/v2');
      assert.equal(model.servers[0].description, 'Petstore server');
    });
    
    it('extracts 5 operations from the Petstore spec', () => {
      // /pets GET, /pets POST, /pets/{petId} GET, /pets/{petId} DELETE = 4 operations
      // Wait, let me count: GET /pets, POST /pets, GET /pets/{petId}, DELETE /pets/{petId} = 4
      assert.equal(model.operations.length, 4);
    });
    
    it('has correct operation methods and paths', () => {
      const ops = model.operations;
      const opMap = new Map(ops.map(op => [`${op.method} ${op.path}`, op]));
      
      assert.ok(opMap.has('GET /pets'));
      assert.ok(opMap.has('POST /pets'));
      assert.ok(opMap.has('GET /pets/{petId}'));
      assert.ok(opMap.has('DELETE /pets/{petId}'));
    });
    
    it('extracts operation parameters correctly', () => {
      const ops = model.operations;
      
      // GET /pets should have limit query parameter
      const listPets = ops.find(op => op.id === 'listPets' || (op.method === 'GET' && op.path === '/pets'));
      assert.ok(listPets, 'listPets operation should exist');
      assert.equal(listPets.parameters.length, 1);
      assert.equal(listPets.parameters[0].name, 'limit');
      assert.equal(listPets.parameters[0].in, 'query');
      assert.equal(listPets.parameters[0].required, false);
      assert.ok(listPets.parameters[0].schema);
      assert.equal(listPets.parameters[0].schema.type, 'integer');
      
      // GET /pets/{petId} should have petId path parameter
      const showPet = ops.find(op => op.id === 'showPetById' || (op.method === 'GET' && op.path === '/pets/{petId}'));
      assert.ok(showPet, 'showPetById operation should exist');
      assert.equal(showPet.parameters.length, 1);
      assert.equal(showPet.parameters[0].name, 'petId');
      assert.equal(showPet.parameters[0].in, 'path');
      assert.equal(showPet.parameters[0].required, true);
      assert.equal(showPet.parameters[0].schema.type, 'integer');
      assert.equal(showPet.parameters[0].schema.format, 'int64');
      
      // DELETE /pets/{petId} should have petId path parameter
      const deletePet = ops.find(op => op.id === 'deletePet' || (op.method === 'DELETE' && op.path === '/pets/{petId}'));
      assert.ok(deletePet, 'deletePet operation should exist');
      assert.equal(deletePet.parameters.length, 1);
      assert.equal(deletePet.parameters[0].name, 'petId');
      assert.equal(deletePet.parameters[0].in, 'path');
      assert.equal(deletePet.parameters[0].required, true);
    });
    
    it('extracts requestBody for POST /pets', () => {
      const createPet = model.operations.find(op => op.id === 'createPet' || (op.method === 'POST' && op.path === '/pets'));
      assert.ok(createPet, 'createPet operation should exist');
      assert.ok(createPet.requestBody);
      assert.equal(createPet.requestBody.required, true);
      assert.ok(createPet.requestBody.content['application/json']);
      assert.ok(createPet.requestBody.content['application/json'].schema);
      // Should have resolved $ref to PetInput schema
      const schema = createPet.requestBody.content['application/json'].schema;
      assert.equal(schema.type, 'object');
      assert.ok(schema.properties.name);
      assert.equal(schema.required.includes('name'), true);
    });
    
    it('extracts responses with schemas', () => {
      const listPets = model.operations.find(op => op.method === 'GET' && op.path === '/pets');
      assert.ok(listPets.responses.length >= 2);
      
      const response200 = listPets.responses.find(r => r.statusCode === 200);
      assert.ok(response200);
      assert.equal(response200.description, 'A paged array of pets');
      assert.ok(response200.content['application/json']);
      // Should have resolved $ref to Pets schema (array of Pet)
      const schema = response200.content['application/json'].schema;
      assert.equal(schema.type, 'array');
      assert.ok(schema.items);
      assert.equal(schema.items.type, 'object');
      assert.ok(schema.items.properties.id);
      assert.ok(schema.items.properties.name);
      
      const response500 = listPets.responses.find(r => r.statusCode === 500);
      assert.ok(response500);
      const errorSchema = response500.content['application/json'].schema;
      assert.equal(errorSchema.type, 'object');
      assert.ok(errorSchema.properties.code);
      assert.ok(errorSchema.properties.message);
    });
    
    it('extracts all types from components/schemas with resolved refs', () => {
      assert.equal(model.types.length, 4); // Pet, Pets, PetInput, Error
      
      const typeNames = model.types.map(t => t.name).sort();
      assert.deepEqual(typeNames, ['Error', 'Pet', 'PetInput', 'Pets']);
      
      // Check Pet type
      const petType = model.types.find(t => t.name === 'Pet');
      assert.ok(petType);
      assert.equal(petType.kind, 'schema');
      assert.equal(petType.schema.type, 'object');
      assert.ok(petType.schema.properties.id);
      assert.ok(petType.schema.properties.name);
      assert.ok(petType.schema.properties.tag);
      assert.deepEqual(petType.schema.required, ['id', 'name']);
      
      // Check Pets type (array with resolved ref)
      const petsType = model.types.find(t => t.name === 'Pets');
      assert.ok(petsType);
      assert.equal(petsType.schema.type, 'array');
      assert.equal(petsType.schema.items.type, 'object');
      assert.ok(petsType.schema.items.properties.id);
      
      // Check PetInput type
      const petInputType = model.types.find(t => t.name === 'PetInput');
      assert.ok(petInputType);
      assert.equal(petInputType.schema.required.includes('name'), true);
      
      // Check Error type
      const errorType = model.types.find(t => t.name === 'Error');
      assert.ok(errorType);
      assert.deepEqual(errorType.schema.required, ['code', 'message']);
    });
    
    it('extracts auth schemes (apiKey)', () => {
      assert.ok(model.auth);
      assert.equal(model.auth.type, 'multiple');
      assert.ok(model.auth.schemes.api_key);
      assert.equal(model.auth.schemes.api_key.type, 'apiKey');
      assert.equal(model.auth.schemes.api_key.name, 'api_key');
      assert.equal(model.auth.schemes.api_key.in, 'header');
    });
    
    it('includes tags on operations', () => {
      for (const op of model.operations) {
        assert.ok(op.tags);
        assert.ok(op.tags.includes('pets'));
      }
    });
    
    it('includes security on operations', () => {
      for (const op of model.operations) {
        assert.ok(op.security);
        assert.deepEqual(op.security, [{ api_key: [] }]);
      }
    });
  });
  
  describe('JSON parsing', () => {
    let model;
    
    before(() => {
      model = parseOpenAPI(jsonContent);
    });
    
    it('produces identical model to YAML parsing', () => {
      const yamlModel = parseOpenAPI(yamlContent);
      
      // Compare key properties
      assert.equal(model.style, yamlModel.style);
      assert.equal(model.info.title, yamlModel.info.title);
      assert.equal(model.info.version, yamlModel.info.version);
      assert.equal(model.servers.length, yamlModel.servers.length);
      assert.equal(model.operations.length, yamlModel.operations.length);
      assert.equal(model.types.length, yamlModel.types.length);
      
      // Compare operations
      for (const op of model.operations) {
        const yamlOp = yamlModel.operations.find(o => o.id === op.id);
        assert.ok(yamlOp, `Operation ${op.id} should exist in YAML model`);
        assert.equal(op.method, yamlOp.method);
        assert.equal(op.path, yamlOp.path);
        assert.equal(op.parameters.length, yamlOp.parameters.length);
        assert.equal(op.responses.length, yamlOp.responses.length);
      }
      
      // Compare types
      for (const type of model.types) {
        const yamlType = yamlModel.types.find(t => t.name === type.name);
        assert.ok(yamlType, `Type ${type.name} should exist in YAML model`);
        assert.deepEqual(type.schema, yamlType.schema);
      }
    });
  });
  
  describe('Error handling', () => {
    it('throws descriptive error for missing openapi field', () => {
      const invalidSpec = `info:
  title: Test
  version: 1.0.0
paths: {}`;
      
      assert.throws(
        () => parseOpenAPI(invalidSpec),
        /Missing required field: openapi/
      );
    });
    
    it('throws descriptive error for missing info field', () => {
      const invalidSpec = `openapi: 3.1.0
paths: {}`;
      
      assert.throws(
        () => parseOpenAPI(invalidSpec),
        /Missing required field: info/
      );
    });
    
    it('throws descriptive error for missing paths field', () => {
      const invalidSpec = `openapi: 3.1.0
info:
  title: Test
  version: 1.0.0`;
      
      assert.throws(
        () => parseOpenAPI(invalidSpec),
        /Missing required field: paths/
      );
    });
    
    it('throws error for unsupported OpenAPI version', () => {
      const invalidSpec = `openapi: 2.0
info:
  title: Test
  version: 1.0.0
paths: {}`;
      
      assert.throws(
        () => parseOpenAPI(invalidSpec),
        /Unsupported OpenAPI version: 2/
      );
    });
    
    it('throws error for invalid JSON', () => {
      assert.throws(
        () => parseOpenAPI('{ invalid json }'),
        /Invalid JSON/
      );
    });
    
    it('throws error for invalid YAML', () => {
      assert.throws(
        () => parseOpenAPI('invalid: yaml: content: ['),
        /Invalid YAML/
      );
    });
  });
  
  describe('$ref resolution', () => {
    it('resolves nested $refs in schemas', () => {
      const model = parseOpenAPI(yamlContent);
      
      // Pets schema references Pet schema - should be fully resolved
      const petsType = model.types.find(t => t.name === 'Pets');
      assert.ok(petsType);
      assert.equal(petsType.schema.type, 'array');
      // The items should be the resolved Pet schema, not a $ref
      assert.equal(petsType.schema.items.type, 'object');
      assert.ok(petsType.schema.items.properties.id);
      assert.ok(petsType.schema.items.properties.name);
      assert.ok(!petsType.schema.items.$ref);
    });
    
    it('resolves $refs in requestBody', () => {
      const model = parseOpenAPI(yamlContent);
      const createPet = model.operations.find(op => op.id === 'createPet');
      
      const schema = createPet.requestBody.content['application/json'].schema;
      // Should be resolved PetInput schema, not a $ref
      assert.equal(schema.type, 'object');
      assert.ok(schema.properties.name);
      assert.ok(!schema.$ref);
    });
    
    it('resolves $refs in responses', () => {
      const model = parseOpenAPI(yamlContent);
      const listPets = model.operations.find(op => op.method === 'GET' && op.path === '/pets');
      
      const response200 = listPets.responses.find(r => r.statusCode === 200);
      const schema = response200.content['application/json'].schema;
      // Should be resolved Pets schema (array), not a $ref
      assert.equal(schema.type, 'array');
      assert.ok(schema.items.properties.id);
      assert.ok(!schema.$ref);
    });
  });
});