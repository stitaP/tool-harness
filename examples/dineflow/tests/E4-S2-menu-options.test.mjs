// US0432: tests for menu item variants and add-ons (epic MF043 / E4).
// Run: node --test tests/E4-S2-menu-options.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  loadMenuOptions,
  saveMenuOptions,
  variantsFor,
  variantFor,
  addonsFor,
  addonById,
  linePrice,
  MENU_OPTIONS_FILE,
} from '../src/modules/menuOptions.ts';
import { loadMenu, saveMenu, stationIdForMenuItem } from '../src/modules/menu.ts';
import { loadStations } from '../src/modules/stations.ts';

function makeDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'us0432-'));
}

// A menu item with half/full variants and an optional extra-cheese add-on,
// mirroring the card's test cases.
function seed(dir) {
  saveMenu(
    [
      {
        id: 'item-paneer',
        name: 'Paneer dish',
        description: 'test item',
        price: 350,
        stationId: 'curry',
        availability: { 'dine-in': true, takeaway: true, delivery: true, online: true },
      },
      {
        id: 'item-plain',
        name: 'Plain item',
        description: 'no variants',
        price: 100,
        stationId: 'tandoor',
        availability: { 'dine-in': true, takeaway: true, delivery: true, online: true },
      },
    ],
    dir,
  );
  saveMenuOptions(
    {
      variants: [
        { id: 'var-half', itemId: 'item-paneer', name: 'half', priceInr: 175, available: true },
        { id: 'var-full', itemId: 'item-paneer', name: 'full', priceInr: 350, available: true },
      ],
      addons: [
        { id: 'addon-cheese', name: 'Extra cheese', priceInr: 50, appliesTo: ['item-paneer'], maxPerItem: 2 },
      ],
    },
    dir,
  );
}

test('half and full variants return their own prices', (t) => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  seed(dir);

  assert.equal(variantFor('item-paneer', 'half', dir).priceInr, 175);
  assert.equal(variantFor('item-paneer', 'full', dir).priceInr, 350);
  assert.equal(variantsFor('item-paneer', dir).length, 2);
});

test('optional add-on can be selected and priced on a line', (t) => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  seed(dir);

  const addons = addonsFor('item-paneer', dir);
  assert.equal(addons.length, 1);
  assert.equal(addons[0].id, 'addon-cheese');
  assert.equal(addonById('addon-cheese', dir).priceInr, 50);

  // Base price + one add-on.
  assert.equal(linePrice('item-paneer', null, ['addon-cheese'], dir), 400);
  // Variant price + add-on.
  assert.equal(linePrice('item-paneer', 'var-half', ['addon-cheese'], dir), 225);
  // Multiple add-ons are additive.
  assert.equal(linePrice('item-paneer', 'var-full', ['addon-cheese', 'addon-cheese'], dir), 450);
});

test('item with no variants returns an empty list', (t) => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  seed(dir);

  assert.deepEqual(variantsFor('item-plain', dir), []);
  assert.deepEqual(addonsFor('item-plain', dir), []);
});

test('linePrice uses variant price or base price and throws on unknown ids', (t) => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  seed(dir);

  assert.equal(linePrice('item-paneer', 'var-half', [], dir), 175);
  assert.equal(linePrice('item-paneer', 'var-full', [], dir), 350);
  assert.equal(linePrice('item-paneer', null, [], dir), 350);
  assert.throws(() => linePrice('no-such-item', null, [], dir), /Unknown menu item/);
  assert.throws(() => linePrice('item-paneer', 'no-such-variant', [], dir), /Unknown variant id/);
  assert.throws(() => linePrice('item-paneer', null, ['no-such-addon'], dir), /Unknown add-on/);
  // Add-on that does not apply to the item.
  assert.throws(() => linePrice('item-plain', null, ['addon-cheese'], dir), /does not apply/);
  // Variant belonging to another item.
  assert.throws(() => linePrice('item-plain', 'var-half', [], dir), /does not belong/);
});

test('variants and add-ons do not break menu station mapping', (t) => {
  const dir = makeDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  seed(dir);

  const stations = loadStations(dir);
  const items = loadMenu(dir);
  for (const item of items) {
    // Still resolves to a known station after options were added.
    assert.equal(stationIdForMenuItem(item, stations), item.stationId);
  }
  assert.equal(stationIdForMenuItem(items[0], stations), 'curry');
  assert.equal(stationIdForMenuItem(items[1], stations), 'tandoor');

  // Options file round-trips through loadMenuOptions.
  const options = loadMenuOptions(dir);
  assert.equal(options.kind, 'menu-options');
  assert.equal(options.variants.length, 2);
  assert.equal(options.addons.length, 1);
  assert.ok(fs.existsSync(path.join(dir, MENU_OPTIONS_FILE)));
});
