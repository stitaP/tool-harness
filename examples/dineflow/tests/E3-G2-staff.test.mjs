// US0429: tests for src/modules/staff.ts (skills, shifts, cooksAvailable)
// plus the /api/kitchen/staff role guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  loadStaff,
  saveStaff,
  isOnShift,
  cooksAvailable,
  StaffValidationError,
  STAFF_FILE,
} from '../src/modules/staff.ts';

function at(dayIndex, hh, mm) {
  // 2026-11-23 is a Monday; dayIndex 0=Sun..6=Sat
  const base = new Date(2026, 10, 22); // Sunday 2026-11-22
  const d = new Date(base);
  d.setDate(base.getDate() + dayIndex);
  d.setHours(hh, mm, 0, 0);
  return d;
}

const MON = 1, FRI = 5, SAT = 6;

function cookC1() {
  return {
    id: 'C1',
    name: 'Cook One',
    role: 'cook',
    skills: ['tandoor'],
    shifts: [{ day: 'Mon', start: '10:00', end: '18:00' }],
  };
}

test('isOnShift: inside shift true, outside false', () => {
  const c1 = cookC1();
  assert.equal(isOnShift(c1, at(MON, 12, 0)), true);
  assert.equal(isOnShift(c1, at(MON, 19, 0)), false);
  assert.equal(isOnShift(c1, at(MON, 10, 0)), true);  // start inclusive
  assert.equal(isOnShift(c1, at(MON, 18, 0)), false); // end exclusive
});

test('isOnShift: night shift crossing midnight counts into the next day', () => {
  const night = {
    id: 'C6',
    name: 'Night cook',
    role: 'cook',
    skills: ['tandoor'],
    shifts: [{ day: 'Fri', start: '20:00', end: '02:00' }],
  };
  assert.equal(isOnShift(night, at(SAT, 1, 0)), true);  // Sat 01:00
  assert.equal(isOnShift(night, at(FRI, 21, 0)), true);  // Fri 21:00
  assert.equal(isOnShift(night, at(SAT, 3, 0)), false);  // Sat 03:00 past end
  assert.equal(isOnShift(night, at(FRI, 19, 0)), false); // Fri 19:00 before start
});

test('cooksAvailable returns only on-shift cooks with the station skill', () => {
  const state = { staff: [cookC1()] };
  const on = cooksAvailable(state, 'tandoor', at(MON, 12, 0));
  assert.deepEqual(on.map((c) => c.id), ['C1']);
  const off = cooksAvailable(state, 'tandoor', at(MON, 19, 0));
  assert.deepEqual(off, []);
});

test('cooksAvailable ignores head chefs and cooks without the skill', () => {
  const state = {
    staff: [
      { id: 'HC1', name: 'Chef', role: 'head_chef', skills: ['tandoor'], shifts: [{ day: 'Mon', start: '10:00', end: '18:00' }] },
      { id: 'C2', name: 'Grill cook', role: 'cook', skills: ['grill'], shifts: [{ day: 'Mon', start: '10:00', end: '18:00' }] },
      cookC1(),
    ],
  };
  assert.deepEqual(cooksAvailable(state, 'tandoor', at(MON, 12, 0)).map((c) => c.id), ['C1']);
});

test('cooksAvailable rejects an unknown station id', () => {
  const state = { staff: [cookC1()] };
  assert.throws(() => cooksAvailable(state, 'no-such-station', at(MON, 12, 0)), /no-such-station/);
});

test('saveStaff rejects skills with an unknown station id, naming it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'staff-'));
  const file = join(dir, 'staff.json');
  try {
    const bad = {
      staff: [{ id: 'C9', name: 'Bad', role: 'cook', skills: ['no-such-station'], shifts: [] }],
    };
    assert.throws(
      () => saveStaff(bad, file),
      (err) => err instanceof StaffValidationError && /no-such-station/.test(err.message),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('load/save round-trip through a file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'staff-'));
  const file = join(dir, 'staff.json');
  try {
    const state = { staff: [cookC1()] };
    saveStaff(state, file);
    const loaded = loadStaff(file);
    assert.deepEqual(loaded, state);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('shipped data/staff.json loads and validates against real station ids', () => {
  const state = loadStaff(STAFF_FILE);
  assert.ok(state.staff.length >= 9, 'spec: 1 head chef + 8 cooks');
  assert.equal(state.staff.filter((s) => s.role === 'head_chef').length, 1);
  assert.equal(state.staff.filter((s) => s.role === 'cook').length, 8);
  for (const member of state.staff) {
    assert.doesNotThrow(() => saveStaff({ staff: [member] }, join(mkdtempSync(join(tmpdir(), 'staff-')), 's.json')));
  }
});

test('POST /api/kitchen/staff without head chef or owner role returns 403', async () => {
  const { createServer } = await import('../apps/console/server.mjs');
  const server = createServer({});
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/kitchen/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user-role': 'waiter' },
      body: JSON.stringify({ staff: [] }),
    });
    assert.equal(res.status, 403);
  } finally {
    server.close();
  }
});
