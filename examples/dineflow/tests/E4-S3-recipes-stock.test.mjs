// US0433: recipes and stock deduction tests (epic MF043 / E4).
// Run: node --test tests/E4-S3-recipes-stock.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  loadRecipes,
  recipeFor,
  saveRecipes,
  BASE_RECIPE_KEY,
} from '../src/modules/recipes.ts';
import {
  loadStock,
  deductForSale,
  receive,
  lowStock,
  setStockItem,
  saveStock,
} from '../src/modules/stock.ts';

function makeDir() {
  return mkdtempSync(join(tmpdir(), 'dineflow-us0433-'));
}

function seed(dir) {
  // Recipe: item "biryani" uses 2 rice + 1 chicken (base), variant "half" uses 1 rice + 1 chicken.
  saveRecipes(
    {
      biryani: {
        base: [
          { ingredientId: 'rice', qty: 2, unit: 'pc' },
          { ingredientId: 'chicken', qty: 1, unit: 'pc' },
        ],
        half: [
          { ingredientId: 'rice', qty: 1, unit: 'pc' },
          { ingredientId: 'chicken', qty: 1, unit: 'pc' },
        ],
      },
    },
    dir,
  );
  saveStock(
    {
      rice: { name: 'Rice', unit: 'pc', onHand: 10, lowAt: 2 },
      chicken: { name: 'Chicken', unit: 'pc', onHand: 5, lowAt: 5 },
    },
    dir,
  );
}

test('recipe can be created for a menu item with ingredient quantities', () => {
  const dir = makeDir();
  try {
    seed(dir);
    const recipes = loadRecipes(dir);
    assert.ok(recipes.biryani, 'recipe exists for item biryani');
    const base = recipeFor('biryani', undefined, dir);
    assert.deepEqual(
      base.map((i) => [i.ingredientId, i.qty, i.unit]).sort(),
      [
        ['chicken', 1, 'pc'],
        ['rice', 2, 'pc'],
      ],
    );
    // Variant recipe is used when a variantId is given.
    const half = recipeFor('biryani', 'half', dir);
    assert.equal(half.find((i) => i.ingredientId === 'rice').qty, 1);
    // Unknown variant falls back to base.
    assert.equal(recipeFor('biryani', 'unknown-variant', dir).length, 2);
    assert.equal(BASE_RECIPE_KEY, 'base');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('selling a menu item deducts the listed ingredients from stock', () => {
  const dir = makeDir();
  try {
    seed(dir);
    const result = deductForSale([{ itemId: 'biryani', qty: 1 }], dir);
    const stock = loadStock(dir);
    assert.equal(stock.rice.onHand, 8, 'rice decreased by 2 (10 -> 8)');
    assert.equal(stock.chicken.onHand, 4, 'chicken decreased by 1 (5 -> 4)');
    assert.deepEqual(result.deducted, { rice: 2, chicken: 1 });
    // qty > 1 multiplies the recipe.
    deductForSale([{ itemId: 'biryani', qty: 2 }], dir);
    assert.equal(loadStock(dir).rice.onHand, 4, 'two more sales deduct 4 rice (8 -> 4)');
    // Variant sale uses the variant recipe.
    deductForSale([{ itemId: 'biryani', variantId: 'half', qty: 1 }], dir);
    assert.equal(loadStock(dir).rice.onHand, 3, 'half portion deducts 1 rice (4 -> 3)');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('low-stock alert is true when onHand is at or below the threshold', () => {
  const dir = makeDir();
  try {
    seed(dir);
    // Chicken starts at 5 with lowAt 5 -> already low.
    assert.deepEqual(lowStock(dir), ['chicken']);
    // Set chicken stock to 0 with low-stock threshold 5 -> alert is true.
    setStockItem('chicken', { name: 'Chicken', unit: 'pc', onHand: 0, lowAt: 5 }, dir);
    assert.ok(lowStock(dir).includes('chicken'), 'chicken is flagged low at 0 with lowAt 5');
    const result = deductForSale([{ itemId: 'biryani', variantId: 'half', qty: 1 }], dir);
    // rice only: chicken is short (0 < 1) so nothing is deducted at all.
    assert.equal(result, undefined, 'unreachable');
  } catch (err) {
    // deductForSale must throw (chicken short) — that is the all-or-nothing path.
    assert.match(String(err), /chicken/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('low-stock alert from a deduction result', () => {
  const dir = makeDir();
  try {
    seed(dir);
    // rice: 10 on hand, lowAt 2. One sale deducts 2 -> 8, not low. Deduct until low.
    let result = deductForSale([{ itemId: 'biryani', qty: 1 }], dir); // rice 8, chicken 4
    assert.ok(!result.low.includes('rice'));
    result = deductForSale([{ itemId: 'biryani', qty: 3 }], dir); // rice 8-6=2 -> at lowAt 2
    assert.ok(result.low.includes('rice'), 'rice flagged low at onHand 2 with lowAt 2');
    assert.ok(result.low.includes('chicken'), 'chicken flagged low (4 <= 5)');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('all-or-nothing: one short ingredient deducts nothing and names the ingredient', () => {
  const dir = makeDir();
  try {
    seed(dir);
    setStockItem('chicken', { name: 'Chicken', unit: 'pc', onHand: 0, lowAt: 5 }, dir);
    assert.throws(
      () => deductForSale([{ itemId: 'biryani', qty: 1 }], dir),
      /chicken/,
    );
    const stock = loadStock(dir);
    assert.equal(stock.rice.onHand, 10, 'rice untouched when chicken is short');
    assert.equal(stock.chicken.onHand, 0, 'chicken untouched');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stock deduction never creates negative stock', () => {
  const dir = makeDir();
  try {
    seed(dir);
    // rice has 10; a sale needs 2. 5 sales = 10 exactly -> ok, 6th fails.
    for (let i = 0; i < 5; i++) {
      // chicken runs out first (5 on hand, 1 per sale) — reseed chicken each time.
      setStockItem('chicken', { name: 'Chicken', unit: 'pc', onHand: 5, lowAt: 5 }, dir);
      deductForSale([{ itemId: 'biryani', qty: 1 }], dir);
    }
    assert.equal(loadStock(dir).rice.onHand, 0, 'rice exactly 0, never negative');
    setStockItem('chicken', { name: 'Chicken', unit: 'pc', onHand: 5, lowAt: 5 }, dir);
    assert.throws(() => deductForSale([{ itemId: 'biryani', qty: 1 }], dir), /rice/);
    assert.equal(loadStock(dir).rice.onHand, 0, 'still 0 after rejected sale');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('receive adds stock and unknown ingredients are rejected', () => {
  const dir = makeDir();
  try {
    seed(dir);
    const item = receive('rice', 5, dir);
    assert.equal(item.onHand, 15);
    assert.equal(loadStock(dir).rice.onHand, 15);
    assert.throws(() => receive('unknown-ing', 1, dir), /unknown-ing/);
    assert.throws(() => deductForSale([{ itemId: 'no-such-item', qty: 1 }], dir), /no-such-item/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
