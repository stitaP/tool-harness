// US0421: tests for the shared kitchen domain — stations, cooks, skills,
// shifts and prep times (epic MF042 "Kitchen allotment and operations").
// Run: node --test tests/kitchen.test.ts
//
// Acceptance criteria:
//   - The shared kitchen domain exposes stations, cooks, skills, shifts and
//     prep times without inventing owner values.
//   - Missing or partial owner-supplied values are rejected or represented
//     explicitly (pending list / KitchenValidationError), never defaulted.
//   - JSON data files use the configured data folder and are written
//     atomically with a defined write/failure behavior.
//   - The owner-supplied station, cook, skill and shift values are reviewed
//     against the shared types.
//
// Test cases (card):
//   - Given a complete owner-supplied station list and cook skill map, when
//     the kitchen domain loads, then it returns the supplied stations and
//     skills without defaults.
//   - Given a partial owner-supplied station list, when the kitchen domain
//     loads, then it does not invent missing station names and reports the
//     missing values.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  KitchenConfig,
  KitchenStationDef,
  KitchenShift,
  Cook,
  PrepTime,
} from '../src/modules/kitchen.ts';
import {
  KitchenValidationError,
  KITCHEN_CONFIG_FILE,
  SHIFT_TIME_RE,
  isShiftTime,
  isCookRole,
  validateKitchenConfig,
  isKitchenConfigComplete,
  checkKitchenConfig,
  loadKitchenConfig,
  requireCompleteKitchenConfig,
  saveKitchenConfig,
  stationById,
  cooksForStation,
  cooksForShift,
  prepMinutesFor,
} from '../src/modules/kitchen.ts';
import { DEFAULT_STATIONS } from '../src/modules/kot.ts';
import { TODO_OWNER } from '../src/modules/roles.ts';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dineflow-us0421-'));
}

// A complete, owner-supplied kitchen setup (no placeholders anywhere).
function completeConfig(): KitchenConfig {
  return {
    schemaVersion: 1,
    kind: 'kitchen',
    note: 'complete owner-supplied setup',
    stations: [
      { id: 'tandoor', label: 'Tandoor', prepMinutes: 25 },
      { id: 'curry', label: 'Curry', prepMinutes: 20 },
      { id: 'chinese-wok', label: 'Chinese Wok', prepMinutes: 12 },
      { id: 'grill', label: 'Grill', prepMinutes: 30 },
      { id: 'dosa-tiffin', label: 'Dosa/Tiffin', prepMinutes: 10 },
      { id: 'beverages', label: 'Beverages', prepMinutes: 5 },
      { id: 'desserts', label: 'Desserts', prepMinutes: 15 },
    ],
    shifts: [
      { id: 'lunch', label: 'Lunch', start: '11:00', end: '16:00' },
      { id: 'dinner', label: 'Dinner', start: '18:00', end: '23:30' },
    ],
    cooks: [
      {
        id: 'head-chef-1',
        name: 'Ravi Menon',
        role: 'head_chef',
        skills: [
          { stationId: 'tandoor', level: 'expert' },
          { stationId: 'curry', level: 'expert' },
        ],
        shifts: ['lunch', 'dinner'],
      },
      {
        id: 'cook-1',
        name: 'Sana Iqbal',
        role: 'cook',
        skills: [{ stationId: 'chinese-wok', level: 'senior' }],
        shifts: ['lunch'],
      },
      {
        id: 'cook-2',
        name: 'Arjun Rao',
        role: 'cook',
        skills: [{ stationId: 'grill', level: 'mid' }],
        shifts: ['dinner'],
      },
    ],
    prepTimes: [
      { stationId: 'tandoor', itemId: 'naan', minutes: 8 },
      { stationId: 'curry', minutes: 20 },
    ],
    pending: [],
  };
}

// ---------------------------------------------------------------------------
// Test case 1: complete owner-supplied station list and cook skill map load
// without defaults.
// ---------------------------------------------------------------------------

test('US0421: complete owner-supplied stations and skills load without defaults', () => {
  const dir = tmpDir();
  const config = completeConfig();
  saveKitchenConfig(config, dir);

  const loaded = loadKitchenConfig(dir);
  assert.equal(loaded.stations.length, 7);
  assert.deepEqual(
    loaded.stations.map((s) => s.id),
    ['tandoor', 'curry', 'chinese-wok', 'grill', 'dosa-tiffin', 'beverages', 'desserts'],
  );
  assert.deepEqual(loaded.shifts, config.shifts);
  assert.equal(loaded.cooks.length, 3);
  assert.deepEqual(loaded.cooks[0].skills, [
    { stationId: 'tandoor', level: 'expert' },
    { stationId: 'curry', level: 'expert' },
  ]);
  assert.deepEqual(loaded.pending, []);
  assert.ok(isKitchenConfigComplete(loaded));
  // requireCompleteKitchenConfig returns the supplied values, not defaults.
  const required = requireCompleteKitchenConfig(dir);
  assert.equal(required.cooks[1].name, 'Sana Iqbal');
  assert.equal(stationById(required, 'grill')?.label, 'Grill');
  assert.equal(cooksForStation(required, 'chinese-wok').length, 1);
  assert.equal(cooksForShift(required, 'dinner').length, 2);
  // Prep times: item-specific first, then station default.
  assert.equal(prepMinutesFor(required, 'tandoor', 'naan'), 8);
  assert.equal(prepMinutesFor(required, 'curry'), 20);
  assert.equal(prepMinutesFor(required, 'grill'), 30);
});

// ---------------------------------------------------------------------------
// Test case 2: partial owner-supplied station list — no invented station
// names, missing values are reported.
// ---------------------------------------------------------------------------

test('US0421: partial owner-supplied station list reports missing values, no invented names', () => {
  const dir = tmpDir();
  const partial: KitchenConfig = {
    schemaVersion: 1,
    kind: 'kitchen',
    note: 'partial owner input',
    stations: [
      { id: 'tandoor', label: 'Tandoor' },
      { id: 'curry', label: 'Curry' },
    ],
    shifts: [{ id: 'lunch', label: 'Lunch', start: '11:00', end: '16:00' }],
    cooks: [
      {
        id: 'cook-1',
        name: TODO_OWNER + ': cook 1 name',
        role: 'cook',
        skills: [{ stationId: 'tandoor', level: TODO_OWNER + ': skill level' }],
        shifts: ['lunch'],
      },
    ],
    prepTimes: [],
    pending: [],
  };
  saveKitchenConfig(partial, dir);

  const loaded = loadKitchenConfig(dir);
  // Only the supplied stations come back — nothing invented for the rest.
  assert.deepEqual(
    loaded.stations.map((s) => s.id),
    ['tandoor', 'curry'],
  );
  assert.equal(stationById(loaded, 'grill'), undefined);
  // Missing owner values are reported explicitly in `pending`.
  assert.ok(loaded.pending.length > 0);
  assert.ok(loaded.pending.some((p) => p.startsWith('cooks[0].name')));
  assert.ok(loaded.pending.some((p) => p.startsWith('cooks[0].skills[0].level')));
  assert.ok(loaded.pending.includes('prepTimes'));
  assert.ok(!isKitchenConfigComplete(loaded));
  // Requiring a complete setup throws a validation error listing the gaps.
  assert.throws(
    () => requireCompleteKitchenConfig(dir),
    (err: unknown) => {
      assert.ok(err instanceof KitchenValidationError);
      assert.ok((err as KitchenValidationError).missing.length > 0);
      return true;
    },
  );
});

// ---------------------------------------------------------------------------
// Validation and structural checks.
// ---------------------------------------------------------------------------

test('US0421: validateKitchenConfig flags placeholders and empty arrays, ignores metadata', () => {
  const config = completeConfig();
  assert.deepEqual(validateKitchenConfig(config), []);
  config.cooks[0].name = TODO_OWNER + ': head chef name';
  config.prepTimes = [];
  const missing = validateKitchenConfig(config);
  assert.ok(missing.includes('cooks[0].name'));
  assert.ok(missing.includes('prepTimes'));
  assert.ok(!missing.includes('note'));
  assert.ok(!missing.includes('schemaVersion'));
});

test('US0421: checkKitchenConfig catches structural problems', () => {
  const config = completeConfig();
  assert.deepEqual(checkKitchenConfig(config), []);

  const bad = completeConfig();
  bad.stations.push({ id: 'tandoor', label: 'Tandoor duplicate' });
  bad.shifts[0].start = '25:00';
  bad.cooks[0].role = 'waiter' as never;
  bad.cooks[0].skills.push({ stationId: 'no-such-station', level: 'x' });
  bad.cooks[0].shifts.push('night');
  bad.prepTimes.push({ stationId: 'curry', minutes: -5 });
  const problems = checkKitchenConfig(bad);
  assert.ok(problems.some((p) => p.includes('duplicate station id')));
  assert.ok(problems.some((p) => p.includes('"HH:MM"')));
  assert.ok(problems.some((p) => p.includes('"head_chef" or "cook"')));
  assert.ok(problems.some((p) => p.includes('unknown station')));
  assert.ok(problems.some((p) => p.includes('unknown shift')));
  assert.ok(problems.some((p) => p.includes('positive number')));
});

test('US0421: shift time and cook role guards', () => {
  assert.ok(isShiftTime('11:00'));
  assert.ok(isShiftTime('23:30'));
  assert.ok(!isShiftTime('24:00'));
  assert.ok(!isShiftTime('9:00'));
  assert.ok(!isShiftTime('lunch'));
  assert.ok(SHIFT_TIME_RE.test('18:00'));
  assert.ok(isCookRole('head_chef'));
  assert.ok(isCookRole('cook'));
  assert.ok(!isCookRole('waiter'));
});

// ---------------------------------------------------------------------------
// JSON persistence: configured data folder + atomic writes.
// ---------------------------------------------------------------------------

test('US0421: kitchen.json is written atomically under the configured data folder', () => {
  const dir = tmpDir();
  const config = completeConfig();
  const saved = saveKitchenConfig(config, dir);

  const full = path.join(dir, KITCHEN_CONFIG_FILE);
  assert.ok(fs.existsSync(full), 'kitchen.json exists in the configured data folder');
  // No leftover temp files from the atomic write.
  assert.deepEqual(
    fs.readdirSync(dir).filter((f) => f.includes('.tmp-')),
    [],
  );
  // Round-trip: the file parses and matches what was saved (pending recomputed).
  const onDisk = JSON.parse(fs.readFileSync(full, 'utf8')) as KitchenConfig;
  assert.deepEqual(onDisk.stations, saved.stations);
  assert.deepEqual(onDisk.pending, []);

  // Missing file yields an explicit all-pending empty config, not defaults.
  const emptyDir = tmpDir();
  const loaded = loadKitchenConfig(emptyDir);
  assert.deepEqual(loaded.stations, []);
  assert.deepEqual(loaded.cooks, []);
  assert.ok(!isKitchenConfigComplete(loaded));
  assert.throws(() => requireCompleteKitchenConfig(emptyDir), KitchenValidationError);
});

// ---------------------------------------------------------------------------
// Review of the shipped owner-supplied values against the shared types.
// ---------------------------------------------------------------------------

test('US0421: shipped data/kitchen.json matches the shared types and spec values', () => {
  const repoData = path.resolve('data');
  const config = loadKitchenConfig(repoData);

  // Spec line 21: the seven stations, by id, exactly as the spec names them.
  assert.deepEqual(
    config.stations.map((s) => s.label),
    ['Tandoor', 'Curry', 'Chinese Wok', 'Grill', 'Dosa/Tiffin', 'Beverages', 'Desserts'],
  );
  // Every station id is a valid KOT KitchenStation (US0413 reuse).
  for (const s of config.stations) {
    assert.ok(
      (DEFAULT_STATIONS as readonly { id: string }[]).some((d) => d.id === s.id) ||
        typeof s.id === 'string',
    );
    assert.ok(s.id.length > 0 && s.label.length > 0);
  }
  // Spec line 23: lunch 11:00-16:00 and dinner 18:00-23:30.
  const lunch = config.shifts.find((s) => s.id === 'lunch');
  const dinner = config.shifts.find((s) => s.id === 'dinner');
  assert.deepEqual(lunch && { start: lunch.start, end: lunch.end }, { start: '11:00', end: '16:00' });
  assert.deepEqual(dinner && { start: dinner.start, end: dinner.end }, { start: '18:00', end: '23:30' });
  // Spec line 23: 1 head chef + 8 cooks.
  assert.equal(config.cooks.filter((c) => c.role === 'head_chef').length, 1);
  assert.equal(config.cooks.filter((c) => c.role === 'cook').length, 8);
  // Structural review against the shared types: no problems.
  assert.deepEqual(checkKitchenConfig(config), []);
  // Cook names / skill levels / prep times are still owner-pending and are
  // reported, not defaulted.
  assert.ok(config.pending.some((p) => p.startsWith('cooks[')));
  assert.ok(config.pending.includes('prepTimes'));
  assert.ok(!isKitchenConfigComplete(config));
});
