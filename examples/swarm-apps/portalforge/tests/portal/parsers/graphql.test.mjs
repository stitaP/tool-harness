// US0274: GraphQL SDL and introspection parser tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseGraphQLSDL, parseGraphQLIntrospection } from '../../../src/portal/parsers/graphql.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', '..', 'fixtures');
const sdl = readFileSync(join(fixtures, 'schema.graphql'), 'utf8');
const introspection = JSON.parse(readFileSync(join(fixtures, 'introspection.json'), 'utf8'));

function countOperations(model, kind) {
  return model.operations.filter(op => op.metadata.kind === kind).length;
}

function findType(model, name) {
  return model.types.find(type => type.name === name);
}

test('parseGraphQLSDL returns an ApiModel with style graphql', () => {
  const model = parseGraphQLSDL(sdl);
  assert.equal(model.style, 'graphql');
  assert.ok(model.info.title);
  assert.ok(Array.isArray(model.operations));
  assert.ok(Array.isArray(model.types));
});

test('SDL root fields become POST /graphql operations with argument definitions', () => {
  const model = parseGraphQLSDL(sdl);
  assert.equal(countOperations(model, 'query'), 3);
  assert.equal(countOperations(model, 'mutation'), 2);
  assert.equal(countOperations(model, 'subscription'), 1);
  assert.equal(model.operations.length, 6);

  for (const op of model.operations) {
    assert.equal(op.method, 'POST');
    assert.equal(op.path, '/graphql');
  }

  const user = model.operations.find(op => op.id === 'query_user');
  assert.ok(user);
  assert.equal(user.parameters.length, 1);
  assert.equal(user.parameters[0].name, 'id');
  assert.equal(user.parameters[0].required, true);
  assert.equal(user.parameters[0].schema.type, 'ID!');

  const users = model.operations.find(op => op.id === 'query_users');
  assert.equal(users.parameters.length, 2);
  assert.equal(users.parameters.find(p => p.name === 'limit').required, false);
  assert.equal(users.parameters.find(p => p.name === 'limit').schema.defaultValue, 10);

  const createUser = model.operations.find(op => op.id === 'mutation_createUser');
  assert.equal(createUser.parameters[0].name, 'input');
  assert.equal(createUser.parameters[0].schema.type, 'CreateUserInput!');
});

test('SDL type system includes custom types with field details', () => {
  const model = parseGraphQLSDL(sdl);
  const names = model.types.map(type => type.name).sort();
  assert.deepEqual(names, [
    'CreateUserInput',
    'DateTime',
    'Mutation',
    'Node',
    'Query',
    'Role',
    'SearchResult',
    'Subscription',
    'Team',
    'User',
  ]);

  const user = findType(model, 'User');
  assert.equal(user.kind, 'Object');
  assert.equal(user.fields.length, 5);
  const email = user.fields.find(f => f.name === 'email');
  assert.equal(email.type, 'String!');
  assert.equal(email.deprecationReason, 'Use contact.email instead.');

  assert.equal(findType(model, 'Node').kind, 'Interface');
  assert.equal(findType(model, 'SearchResult').kind, 'Union');
  assert.deepEqual(findType(model, 'SearchResult').possibleTypes.sort(), ['Team', 'User']);
  assert.equal(findType(model, 'DateTime').kind, 'Scalar');
  assert.equal(findType(model, 'Role').kind, 'Enum');
  assert.equal(findType(model, 'CreateUserInput').kind, 'InputObject');
  assert.equal(findType(model, 'CreateUserInput').fields.length, 3);
});

test('SDL directives are preserved in type.metadata.directives', () => {
  const model = parseGraphQLSDL(sdl);

  const dateTime = findType(model, 'DateTime');
  assert.ok(dateTime.metadata.directives.some(d => d.name === 'specifiedBy'));
  assert.equal(
    dateTime.metadata.directives.find(d => d.name === 'specifiedBy').args.url,
    'https://scalars.graphql.org/andimarek/date-time',
  );

  const user = findType(model, 'User');
  assert.ok(user.metadata.directives.some(d => d.name === 'deprecated'));
  const deprecated = user.metadata.directives.find(d => d.name === 'deprecated');
  assert.equal(deprecated.args.reason, 'Use contact.email instead.');

  const role = findType(model, 'Role');
  assert.ok(role.metadata.directives.some(d => d.name === 'deprecated'));
});

test('parseGraphQLIntrospection returns an ApiModel with style graphql', () => {
  const model = parseGraphQLIntrospection(introspection);
  assert.equal(model.style, 'graphql');
  assert.ok(Array.isArray(model.operations));
  assert.ok(Array.isArray(model.types));
});

test('introspection produces identical operation and type counts to SDL', () => {
  const fromSdl = parseGraphQLSDL(sdl);
  const fromIntro = parseGraphQLIntrospection(introspection);

  assert.equal(fromIntro.operations.length, fromSdl.operations.length);
  assert.equal(countOperations(fromIntro, 'query'), countOperations(fromSdl, 'query'));
  assert.equal(countOperations(fromIntro, 'mutation'), countOperations(fromSdl, 'mutation'));
  assert.equal(countOperations(fromIntro, 'subscription'), countOperations(fromSdl, 'subscription'));
  assert.equal(fromIntro.types.length, fromSdl.types.length);
  assert.deepEqual(
    fromIntro.types.map(t => t.name).sort(),
    fromSdl.types.map(t => t.name).sort(),
  );
  assert.deepEqual(
    fromIntro.operations.map(op => op.id).sort(),
    fromSdl.operations.map(op => op.id).sort(),
  );
});

test('introspection preserves field arguments and deprecation info', () => {
  const model = parseGraphQLIntrospection(introspection);
  const user = model.operations.find(op => op.id === 'query_user');
  assert.equal(user.parameters[0].name, 'id');
  assert.equal(user.parameters[0].required, true);

  const userType = findType(model, 'User');
  const email = userType.fields.find(f => f.name === 'email');
  assert.equal(email.deprecationReason, 'Use contact.email instead.');
  assert.ok(userType.metadata.directives.some(d => d.name === 'deprecated'));

  const dateTime = findType(model, 'DateTime');
  assert.ok(dateTime.metadata.directives.some(d => d.name === 'specifiedBy'));
});

test('invalid input is rejected', () => {
  assert.throws(() => parseGraphQLSDL(''), TypeError);
  assert.throws(() => parseGraphQLIntrospection({}), TypeError);
});
