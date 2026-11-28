import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getDataDir,
  ensureDataDir,
  filePathFor,
  writeJsonAtomic,
  readJson,
  appendJsonlAtomic,
} from '../src/lib/jsonStore.ts';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dineflow-e1s1-'));

test('E1-S1: given an empty data folder, the store initializes without error', () => {
  const dir = path.join(tmpRoot, 'empty-data');
  fs.mkdirSync(dir, { recursive: true });
  const resolved = ensureDataDir(dir);
  assert.ok(fs.existsSync(resolved), 'data folder should exist after init');
  assert.equal(resolved, dir);
});

test('E1-S1: writeJsonAtomic writes valid JSON and readJson reads it back', () => {
  const dir = path.join(tmpRoot, 'store-data');
  const payload = { id: 'menu-1', name: 'Butter Chicken', price: 240, currency: 'INR', available: true };
  writeJsonAtomic(dir, 'menu.json', payload);
  const loaded = readJson(dir, 'menu.json', null);
  assert.deepEqual(loaded, payload);
});

test('E1-S1: appendJsonlAtomic appends two records as separate JSONL lines', () => {
  const dir = path.join(tmpRoot, 'store-data');
  appendJsonlAtomic(dir, 'orders.jsonl', { id: 'ord-1', status: 'pending' });
  appendJsonlAtomic(dir, 'orders.jsonl', { id: 'ord-2', status: 'confirmed' });
  const content = fs.readFileSync(filePathFor(dir, 'orders.jsonl'), 'utf8');
  const lines = content.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.deepEqual(JSON.parse(lines[0]), { id: 'ord-1', status: 'pending' });
  assert.deepEqual(JSON.parse(lines[1]), { id: 'ord-2', status: 'confirmed' });
});

test('E1-S1: writeJsonAtomic replaces content and leaves no temp file behind', () => {
  const dir = path.join(tmpRoot, 'store-data');
  writeJsonAtomic(dir, 'menu.json', { id: 'menu-1', name: 'Butter Chicken', price: 240, currency: 'INR', available: true });
  writeJsonAtomic(dir, 'menu.json', { id: 'menu-2', name: 'Biryani', price: 180, currency: 'INR', available: true });
  const loaded = readJson(dir, 'menu.json', null);
  assert.equal(loaded.id, 'menu-2');
  assert.ok(!fs.existsSync(filePathFor(dir, 'menu.json.tmp-')), 'no temp file should remain');
});
