// US0438: tests for multi-cuisine recipe scaling and station handoff.
// Run: node --test tests/E4-G3-recipe-scaling.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  scaleRecipe,
  stationHandoff,
  createScaledTask,
  cuisineFactor,
  loadCuisineFactors,
} from '../src/modules/recipeScaling.ts';

// Deterministic fixtures in a temp DATA_DIR (the real data/ files carry
// TODO_OWNER placeholders until the owner supplies real values).
function makeDataDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'us0438-'));
  writeFileSync(
    path.join(dir, 'cuisine-factors.json'),
    JSON.stringify({
      schemaVersion: 1,
      kind: 'cuisine-factors',
      factors: { indian: 1.0, chinese: 1.25, default: 1.0 },
    }),
  );
  writeFileSync(
    path.join(dir, 'menu.json'),
    JSON.stringify({
      items: [
        {
          id: 'chicken-curry',
          name: 'Chicken Curry',
          cuisine: 'indian',
          stations: ['tandoor', 'curry'],
        },
        {
          id: 'veg-biryani',
          name: 'Veg Biryani',
          cuisine: 'indian',
          stations: ['biryani'],
        },
        {
          id: 'chowmein',
          name: 'Veg Chowmein',
          cuisine: 'chinese',
          stations: ['wok'],
        },
      ],
    }),
  );
  writeFileSync(
    path.join(dir, 'recipes.json'),
    JSON.stringify({
      'chicken-curry': {
        base: [
          { ingredientId: 'chicken', qty: 250, unit: 'g' },
          { ingredientId: 'onion', qty: 100, unit: 'g' },
          { ingredientId: 'masala', qty: 20, unit: 'g' },
        ],
        full: [
          { ingredientId: 'chicken', qty: 500, unit: 'g' },
          { ingredientId: 'onion', qty: 200, unit: 'g' },
          { ingredientId: 'masala', qty: 40, unit: 'g' },
        ],
      },
      'veg-biryani': {
        base: [
          { ingredientId: 'rice', qty: 150, unit: 'g' },
          { ingredientId: 'veg', qty: 120, unit: 'g' },
        ],
      },
      chowmein: {
        base: [
          { ingredientId: 'noodles', qty: 100, unit: 'g' },
          { ingredientId: 'oil', qty: 10, unit: 'ml' },
        ],
      },
    }),
  );
  return dir;
}

test('chicken curry recipe scales for a family meal portion (4 portions, indian factor 1.0)', () => {
  const dir = makeDataDir();
  const scaled = scaleRecipe('chicken-curry', 'full', 4, dir);
  assert.equal(scaled.cuisine, 'indian');
  assert.equal(scaled.cuisineFactor, 1.0);
  assert.equal(scaled.multiplier, 4);
  // full variant base: chicken 500g -> 2000g for 4 portions
  const chicken = scaled.ingredients.find((i) => i.ingredientId === 'chicken');
  const onion = scaled.ingredients.find((i) => i.ingredientId === 'onion');
  const masala = scaled.ingredients.find((i) => i.ingredientId === 'masala');
  assert.equal(chicken.qty, 2000);
  assert.equal(chicken.baseQty, 500);
  assert.equal(onion.qty, 800);
  assert.equal(masala.qty, 160);
  assert.equal(chicken.unit, 'g');
});

test('vegetarian recipe scales without an incorrect ingredient factor', () => {
  const dir = makeDataDir();
  const scaled = scaleRecipe('veg-biryani', undefined, 2, dir);
  assert.equal(scaled.cuisine, 'indian');
  assert.equal(scaled.cuisineFactor, 1.0);
  assert.equal(scaled.multiplier, 2);
  const rice = scaled.ingredients.find((i) => i.ingredientId === 'rice');
  const veg = scaled.ingredients.find((i) => i.ingredientId === 'veg');
  assert.equal(rice.qty, 300);
  assert.equal(veg.qty, 240);
});

test('cuisine factor multiplies quantities (chinese factor 1.25)', () => {
  const dir = makeDataDir();
  const scaled = scaleRecipe('chowmein', undefined, 2, dir);
  assert.equal(scaled.cuisine, 'chinese');
  assert.equal(scaled.cuisineFactor, 1.25);
  assert.equal(scaled.multiplier, 2.5);
  const noodles = scaled.ingredients.find((i) => i.ingredientId === 'noodles');
  const oil = scaled.ingredients.find((i) => i.ingredientId === 'oil');
  assert.equal(noodles.qty, 250);
  assert.equal(oil.qty, 25);
});

test('unknown cuisine falls back to the default factor of 1', () => {
  const dir = makeDataDir();
  assert.equal(cuisineFactor('thai', dir), 1.0);
  assert.equal(cuisineFactor(undefined, dir), 1.0);
});

test('station handoff fires when a dish needs a second station', () => {
  const dir = makeDataDir();
  const at = '2026-11-27T12:00:00.000Z';
  const handoff = stationHandoff({ itemId: 'chicken-curry', station: 'tandoor' }, dir, at);
  assert.deepEqual(handoff, { fromStation: 'tandoor', toStation: 'curry', at });
  // last station: no handoff
  assert.equal(stationHandoff({ itemId: 'chicken-curry', station: 'curry' }, dir, at), null);
  // single-station dish: no handoff
  assert.equal(stationHandoff({ itemId: 'veg-biryani', station: 'biryani' }, dir, at), null);
});

test('scaled recipe is used for the kitchen allotment task at the assigned station', () => {
  const dir = makeDataDir();
  const at = '2026-11-27T12:05:00.000Z';
  const task = createScaledTask({ itemId: 'chicken-curry', station: 'tandoor', quantity: 3 }, dir, at);
  assert.equal(task.station, 'tandoor');
  assert.equal(task.portions, 3);
  assert.equal(task.multiplier, 3);
  const chicken = task.ingredients.find((i) => i.ingredientId === 'chicken');
  // base (no variant) chicken 250g x 3 portions x 1.0 = 750g
  assert.equal(chicken.qty, 750);
  assert.ok(task.taskId.length > 0);
  assert.equal(task.createdAt, at);
});

test('invalid portions are rejected', () => {
  const dir = makeDataDir();
  assert.throws(() => scaleRecipe('chicken-curry', undefined, 0, dir), /positive portions/);
  assert.throws(() => scaleRecipe('chicken-curry', undefined, -2, dir), /positive portions/);
});

test('loadCuisineFactors reads the factors map', () => {
  const dir = makeDataDir();
  const factors = loadCuisineFactors(dir);
  assert.equal(factors.indian, 1.0);
  assert.equal(factors.chinese, 1.25);
});
