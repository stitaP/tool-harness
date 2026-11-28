// US04312: tests for menu time-of-day availability, photo menu and
// recipe-driven stock deduction on sale (epic MF043 / E4).
// Run: node --test tests/E4-G7-menu-config.test.mjs
//
// Covers the card's test cases:
//  - After-hours item is unavailable.
//  - Photo renders for menu item.
//  - Sale deducts recipe stock.
//
// Exercises the tested core in src/modules/menuAvailability.ts (this card),
// src/modules/recipes.ts and src/modules/stock.ts (US0433), plus the owner
// screen apps/console/public/owner/menu-photos.js, against a temp data dir.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const screenFile = join(root, 'apps', 'console', 'public', 'owner', 'menu-photos.js');

const avail = await import(join(root, 'src', 'modules', 'menuAvailability.ts'));
const recipes = await import(join(root, 'src', 'modules', 'recipes.ts'));
const stock = await import(join(root, 'src', 'modules', 'stock.ts'));

const {
  isAvailable,
  availableNow,
  windowMatches,
  photoFor,
  photoUrl,
  loadMenuAvailability,
  saveMenuAvailability,
  setMenuAvailabilityEntry,
  removeMenuAvailabilityEntry,
  isMenuAvailabilityFile,
  MENU_AVAILABILITY_FILE,
} = avail;

let dir;

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'us04312-menu-'));
  // Breakfast item: weekday mornings only. Dinner item: evenings only.
  saveMenuAvailability(
    {
      'dosa': {
        windows: [{ days: ['mon', 'tue', 'wed', 'thu', 'fri'], from: '06:00', to: '11:00' }],
        photo: 'media/dosa.jpg',
      },
      'biryani': {
        windows: [{ days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], from: '18:00', to: '23:00' }],
      },
    },
    dir,
  );
  // Recipe for dosa (base variant): 200 g rice + 50 g urad dal per serving.
  recipes.saveRecipes(
    {
      dosa: {
        base: [
          { ingredientId: 'rice', qty: 200, unit: 'g' },
          { ingredientId: 'urad-dal', qty: 50, unit: 'g' },
        ],
      },
    },
    dir,
  );
  stock.saveStock(
    {
      rice: { name: 'Rice', unit: 'g', onHand: 1000, lowAt: 100 },
      'urad-dal': { name: 'Urad dal', unit: 'g', onHand: 500, lowAt: 50 },
    },
    dir,
  );
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

test('after-hours item is unavailable, in-hours item is available', () => {
  const data = loadMenuAvailability(dir);
  // Monday 08:00 -> dosa window open, biryani closed.
  const morning = new Date(2026, 10, 30, 8, 0); // Mon 30 Nov 2026, 08:00 local
  assert.equal(morning.getDay(), 1);
  assert.equal(isAvailable('dosa', morning, data), true);
  assert.equal(isAvailable('biryani', morning, data), false, 'biryani is after-hours in the morning');
  // Monday 20:00 -> biryani open, dosa closed.
  const evening = new Date(2026, 10, 30, 20, 0);
  assert.equal(isAvailable('biryani', evening, data), true);
  assert.equal(isAvailable('dosa', evening, data), false, 'dosa is after-hours in the evening');
  // Saturday 08:00 -> dosa window is weekdays only.
  const satMorning = new Date(2026, 10, 28, 8, 0); // Sat 28 Nov 2026
  assert.equal(satMorning.getDay(), 6);
  assert.equal(isAvailable('dosa', satMorning, data), false);
  // Item with no entry is always available.
  assert.equal(isAvailable('idli', morning, data), true);
  // availableNow returns only the ids available at that moment.
  assert.deepEqual(availableNow(morning, data).sort(), ['biryani' in data ? 'dosa' : 'dosa'].sort());
  assert.ok(availableNow(morning, data).includes('dosa'));
  assert.ok(!availableNow(morning, data).includes('biryani'));
  assert.ok(availableNow(evening, data).includes('biryani'));
  assert.ok(!availableNow(evening, data).includes('dosa'));
});

test('window matching handles midnight-crossing and 24h windows', () => {
  const late = { days: ['fri'], from: '22:00', to: '02:00' };
  assert.equal(windowMatches(late, new Date(2026, 10, 27, 23, 30)), true); // Fri 23:30
  assert.equal(windowMatches(late, new Date(2026, 10, 28, 1, 0)), false, 'Sat 01:00 is outside (day not in list)');
  const friLate = new Date(2026, 10, 27, 23, 30);
  assert.equal(windowMatches({ days: ['fri'], from: '22:00', to: '02:00' }, friLate), true);
  const full = { days: ['mon'], from: '00:00', to: '00:00' };
  assert.equal(windowMatches(full, new Date(2026, 10, 30, 15, 0)), true, '00:00-00:00 means all day');
});

test('photo metadata renders for a menu item', () => {
  const data = loadMenuAvailability(dir);
  assert.equal(photoFor('dosa', data), 'media/dosa.jpg');
  assert.equal(photoFor('biryani', data), undefined);
  assert.equal(photoUrl('media/dosa.jpg'), '/media/dosa.jpg');
  // The owner screen renders the photo as an <img> with the resolved URL.
  const js = readFileSync(screenFile, 'utf8');
  assert.match(js, /<img class="photo"/, 'screen must render an <img> for the photo');
  assert.match(js, /photoUrl\(/, 'screen must resolve the photo path with photoUrl()');
  assert.match(js, /\/api\/menu-availability/, 'screen must call the availability API');
  assert.ok(existsSync(join(dir, MENU_AVAILABILITY_FILE)), 'availability file written');
});

test('sale deducts recipe stock', () => {
  const before = stock.loadStock(dir);
  assert.equal(before.rice.onHand, 1000);
  assert.equal(before['urad-dal'].onHand, 500);
  const result = stock.deductForSale([{ itemId: 'dosa', qty: 2 }], dir);
  assert.deepEqual(result.deducted, { rice: 400, 'urad-dal': 100 });
  const afterSale = stock.loadStock(dir);
  assert.equal(afterSale.rice.onHand, 1000 - 2 * 200, 'rice deducted per recipe qty x sale qty');
  assert.equal(afterSale['urad-dal'].onHand, 500 - 2 * 50, 'urad dal deducted per recipe qty x sale qty');
  // Stock never goes below 0: reject instead.
  assert.throws(
    () => stock.deductForSale([{ itemId: 'dosa', qty: 100 }], dir),
    /below 0|insufficient/i,
  );
  assert.equal(stock.loadStock(dir).rice.onHand, afterSale.rice.onHand, 'failed sale changes nothing');
});

test('availability entries can be updated and removed under the lock', async () => {
  await setMenuAvailabilityEntry(
    'idli',
    { windows: [{ days: ['sat', 'sun'], from: '07:00', to: '12:00' }] },
    dir,
  );
  let data = loadMenuAvailability(dir);
  assert.equal(isMenuAvailabilityFile(data), true);
  assert.equal(isAvailable('idli', new Date(2026, 10, 28, 9, 0), data), true); // Sat 09:00
  assert.equal(isAvailable('idli', new Date(2026, 10, 30, 9, 0), data), false); // Mon 09:00
  await removeMenuAvailabilityEntry('idli', dir);
  data = loadMenuAvailability(dir);
  assert.equal(isAvailable('idli', new Date(2026, 10, 30, 9, 0), data), true, 'no entry = always available');
});
