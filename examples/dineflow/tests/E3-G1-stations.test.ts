// US0428: tests for the multi-cuisine kitchen station configuration screen
// (epic MF042). Check: node --test tests/E3-G1-stations.test.ts
//
// Test cases from the card:
//   - All six station groups render.
//   - Station pause blocks new allotment.
//   - Cook assignment validates skill.
//   - Station status persists.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DEFAULT_STATIONS,
  STATION_CONFIG_FILE,
  loadStationConfig,
  saveStationConfig,
  restoreDefaultStationConfig,
  renderStationGroups,
  setStationState,
  stationAcceptsNewAllotment,
  assignCook,
  unassignCook,
  cookHasStationSkill,
  skilledCooksForStation,
  isStationState,
} from '../src/server/kitchen/stations.ts';
import type { StationConfigState } from '../src/server/kitchen/stations.ts';
import { readJson } from '../src/lib/jsonStore.ts';
import type { KitchenConfig } from '../src/modules/kitchen.ts';

function tmpDataDir(): string {
  return mkdtempSync(join(tmpdir(), 'us0428-stations-'));
}

function sampleKitchen(): KitchenConfig {
  return {
    schemaVersion: 1,
    kind: 'kitchen',
    note: 'test kitchen',
    stations: DEFAULT_STATIONS.map((s) => ({ ...s })),
    shifts: [
      { id: 'lunch', label: 'Lunch', start: '11:00', end: '16:00' },
      { id: 'dinner', label: 'Dinner', start: '18:00', end: '23:30' },
    ],
    cooks: [
      {
        id: 'cook_tandoor',
        name: 'Ravi',
        role: 'cook',
        skills: [{ stationId: 'tandoor', level: 'senior' }],
        shifts: ['lunch', 'dinner'],
      },
      {
        id: 'cook_wok',
        name: 'Mei',
        role: 'cook',
        skills: [{ stationId: 'chinese_wok', level: 'junior' }],
        shifts: ['dinner'],
      },
    ],
    prepTimes: [],
    pending: [],
  };
}

test('all station groups render (spec line 21: tandoor, curry, Chinese wok, grill, dosa/tiffin, beverages, desserts)', () => {
  const dir = tmpDataDir();
  try {
    const state = loadStationConfig(dir);
    const groups = renderStationGroups(state);
    assert.equal(groups.length, 7);
    const ids = groups.map((g) => g.id);
    for (const expected of ['tandoor', 'curry', 'chinese_wok', 'grill', 'dosa_tiffin', 'beverages', 'desserts']) {
      assert.ok(ids.includes(expected), `missing station group ${expected}`);
    }
    for (const g of groups) {
      assert.ok(g.label.length > 0, `station ${g.id} has a label`);
      assert.ok(isStationState(g.state), `station ${g.id} has a valid state`);
      assert.equal(g.state, 'active');
      assert.deepEqual(g.assignedCooks, []);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('station pause blocks new allotment and resume re-enables it', () => {
  const dir = tmpDataDir();
  try {
    let state = loadStationConfig(dir);
    assert.equal(stationAcceptsNewAllotment(state, 'tandoor'), true);
    state = setStationState(state, 'tandoor', 'paused');
    assert.equal(stationAcceptsNewAllotment(state, 'tandoor'), false, 'paused station must block new allotment');
    const group = renderStationGroups(state).find((g) => g.id === 'tandoor');
    assert.equal(group?.state, 'paused');
    assert.equal(group?.paused, true);
    // other stations unaffected
    assert.equal(stationAcceptsNewAllotment(state, 'curry'), true);
    // resume
    state = setStationState(state, 'tandoor', 'active');
    assert.equal(stationAcceptsNewAllotment(state, 'tandoor'), true);
    // unknown station / state rejected
    assert.throws(() => setStationState(state, 'nope', 'paused'), /unknown station/);
    assert.throws(() => setStationState(state, 'tandoor', 'broken' as never), /unknown station state/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cook assignment validates skill', () => {
  const dir = tmpDataDir();
  try {
    const kitchen = sampleKitchen();
    let state = loadStationConfig(dir);
    // skilled cook can be assigned
    const ok = assignCook(state, kitchen, 'tandoor', 'cook_tandoor');
    assert.equal(ok.result.ok, true);
    state = ok.state;
    assert.deepEqual(state.assignments['tandoor'], ['cook_tandoor']);
    assert.equal(cookHasStationSkill(kitchen, 'cook_tandoor', 'tandoor'), true);
    // cook without the station skill is rejected
    const bad = assignCook(state, kitchen, 'tandoor', 'cook_wok');
    assert.equal(bad.result.ok, false);
    assert.match(bad.result.reason, /no skill/);
    assert.deepEqual(bad.state.assignments['tandoor'], ['cook_tandoor'], 'rejected assignment must not change state');
    // unknown cook rejected
    const unknown = assignCook(state, kitchen, 'curry', 'ghost');
    assert.equal(unknown.result.ok, false);
    // unknown station rejected
    const badStation = assignCook(state, kitchen, 'nope', 'cook_tandoor');
    assert.equal(badStation.result.ok, false);
    // skilled cooks listed for the picker
    assert.deepEqual(skilledCooksForStation(kitchen, 'chinese_wok').map((c) => c.id), ['cook_wok']);
    // unassign
    state = unassignCook(state, 'tandoor', 'cook_tandoor');
    assert.deepEqual(state.assignments['tandoor'], []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('station status persists across save/load (and undo restores defaults)', () => {
  const dir = tmpDataDir();
  try {
    const kitchen = sampleKitchen();
    let state = loadStationConfig(dir);
    state = setStationState(state, 'grill', 'paused');
    state = assignCook(state, kitchen, 'grill', 'cook_tandoor').state; // rejected: no grill skill
    state = assignCook(state, kitchen, 'tandoor', 'cook_tandoor').state;
    saveStationConfig(state, dir);

    // raw file exists under the data folder
    const raw = readJson<StationConfigState>(dir, STATION_CONFIG_FILE, null as never);
    assert.ok(raw, 'kitchen-stations.json written');

    const reloaded = loadStationConfig(dir);
    const grill = renderStationGroups(reloaded).find((g) => g.id === 'grill');
    assert.equal(grill?.state, 'paused', 'paused state persisted');
    assert.equal(stationAcceptsNewAllotment(reloaded, 'grill'), false);
    assert.deepEqual(reloaded.assignments['tandoor'], ['cook_tandoor'], 'assignment persisted');
    assert.equal(stationAcceptsNewAllotment(reloaded, 'curry'), true, 'active stations stay active');

    // undo: restore defaults and clear overrides
    const restored = restoreDefaultStationConfig(dir);
    const groups = renderStationGroups(restored);
    assert.equal(groups.length, 7);
    for (const g of groups) assert.equal(g.state, 'active');
    assert.deepEqual(restored.assignments, {});
    const reloaded2 = loadStationConfig(dir);
    assert.equal(stationAcceptsNewAllotment(reloaded2, 'grill'), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
