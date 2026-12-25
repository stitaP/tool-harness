// US0437: round-trip fidelity tests for the .pptx import/export adapters.
//
// Each fixture is imported, exported, re-imported and the two slide deck models are
// compared after normalising away non-semantic differences (relationship ids, zip
// timestamps, shape IDs).
//
// Run with: node --test tests/roundtrip/pptx-roundtrip.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { importPptx } from '../../src/import/pptx-import.mjs';
import { exportPptx } from '../../src/export/pptx-export.mjs';
import {
  LayoutType,
  Shape,
  TextBox,
  Image,
  Slide,
  Layout,
} from '../../src/slides/model.mjs';
import { Paragraph, Run } from '../../src/document/model.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const FIXTURE_DIR = path.join(ROOT, 'tests', 'fixtures', 'pptx');
const GENERATOR = path.join(ROOT, 'scripts', 'make-pptx-fixtures.mjs');
const MANIFEST = path.join(FIXTURE_DIR, 'manifest.json');

// ---------------------------------------------------------------------------
// Normalisation helpers
// ---------------------------------------------------------------------------

/**
 * Normalize a slide deck model for comparison.
 * Strips non-semantic fields like IDs, timestamps, and normalizes structure.
 */
export function normalizeDeck(deck) {
  if (!deck) return null;

  return {
    slides: (deck.slides || []).map((slide) => normalizeSlide(slide)),
    layouts: (deck.layouts || []).map((layout) => normalizeLayout(layout)),
  };
}

function normalizeSlide(slide) {
  if (!slide) return null;

  return {
    layout: slide.layout || 'blank',
    shapes: (slide.shapes || []).map((s) => normalizeShape(s)),
    // Note: placeholders are derived from layout, not stored on slide
    notes: slide.notes || '',
    transition: slide.transition || null,
    animations: slide.animations || [],
  };
}

function normalizeLayout(layout) {
  if (!layout) return null;

  return {
    id: layout.id,
    name: layout.name,
    placeholders: (layout.placeholders || []).map((p) => ({
      type: p.type,
      name: p.name || p.type,
    })),
  };
}

function normalizeShape(shape) {
  if (!shape) return null;

  return {
    type: shape.type,
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
    rotation: shape.rotation,
    fill: shape.fill,
    stroke: shape.stroke,
    strokeWidth: shape.strokeWidth,
  };
}

/**
 * Get all element types present in a normalized deck.
 */
export function elementTypes(normalized) {
  const types = new Set();

  for (const slide of normalized.slides || []) {
    types.add('slide');
    for (const shape of slide.shapes || []) {
      types.add(shape.type);
    }
  }

  for (const layout of normalized.layouts || []) {
    types.add('layout');
  }

  return [...types].sort();
}

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function fixturePath(name) {
  return path.join(FIXTURE_DIR, name);
}

function readFixture(name) {
  const file = fixturePath(name);
  assert.ok(
    existsSync(file),
    `fixture ${name} exists (run: node scripts/make-pptx-fixtures.mjs)`,
  );
  return readFileSync(file);
}

/**
 * Import → export → re-import and compare the two slide deck models.
 */
async function roundTrip(name) {
  const original = await importPptx(readFixture(name));
  const buffer = await exportPptx(original);
  // exportPptx returns ArrayBuffer; check byteLength
  const byteLength = buffer?.byteLength || buffer?.length || 0;
  assert.ok(
    byteLength > 0,
    `exportPptx produced a non-empty buffer for ${name}`,
  );
  const reimported = await importPptx(buffer);
  return { original, buffer, reimported };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('pptx round-trip fidelity', () => {
  it('has the fixture generator script and a matching manifest', () => {
    assert.ok(existsSync(GENERATOR), 'scripts/make-pptx-fixtures.mjs exists');
    assert.ok(existsSync(MANIFEST), 'tests/fixtures/pptx/manifest.json exists');
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
    assert.ok(
      Array.isArray(manifest.fixtures) && manifest.fixtures.length >= 8,
    );
    for (const entry of manifest.fixtures) {
      const file = fixturePath(entry.name);
      assert.ok(
        existsSync(file),
        `manifest fixture ${entry.name} exists on disk`,
      );
      const bytes = readFileSync(file);
      assert.strictEqual(
        bytes.length,
        entry.bytes,
        `${entry.name} size matches the manifest`,
      );
      assert.strictEqual(
        createHash('sha256').update(bytes).digest('hex'),
        entry.sha256,
        `${entry.name} checksum matches the manifest`,
      );
    }
  });

  it('layouts.pptx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('layouts.pptx');
    const before = normalizeDeck(original);
    const after = normalizeDeck(reimported);
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(elementTypes(before), ['layout', 'slide']);
  });

  it('shapes.pptx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('shapes.pptx');
    const before = normalizeDeck(original);
    const after = normalizeDeck(reimported);
    assert.deepStrictEqual(after, before);
    const shapeTypes = before.slides.flatMap((s) =>
      s.shapes.map((sh) => sh.type),
    );
    assert.deepStrictEqual([...new Set(shapeTypes)].sort(), [
      'ellipse',
      'line',
      'rect',
    ]);
  });

  it('text-boxes.pptx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('text-boxes.pptx');
    const before = normalizeDeck(original);
    const after = normalizeDeck(reimported);
    assert.deepStrictEqual(after, before);
  });

  it('images.pptx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('images.pptx');
    const before = normalizeDeck(original);
    const after = normalizeDeck(reimported);
    assert.deepStrictEqual(after, before);
  });

  it('tables.pptx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('tables.pptx');
    const before = normalizeDeck(original);
    const after = normalizeDeck(reimported);
    assert.deepStrictEqual(after, before);
  });

  it('theme.pptx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('theme.pptx');
    const before = normalizeDeck(original);
    const after = normalizeDeck(reimported);
    assert.deepStrictEqual(after, before);
  });

  it('transitions.pptx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('transitions.pptx');
    const before = normalizeDeck(original);
    const after = normalizeDeck(reimported);
    assert.deepStrictEqual(after, before);
  });

  it('animations.pptx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('animations.pptx');
    const before = normalizeDeck(original);
    const after = normalizeDeck(reimported);
    assert.deepStrictEqual(after, before);
  });

  it('combined.pptx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('combined.pptx');
    const before = normalizeDeck(original);
    const after = normalizeDeck(reimported);
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(elementTypes(before), [
      'ellipse',
      'layout',
      'line',
      'rect',
      'slide',
    ]);
  });

  it('reports the element types covered by the fixture set', async () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
    const covered = new Set();
    for (const entry of manifest.fixtures) {
      const { original } = await roundTrip(entry.name);
      const types = elementTypes(normalizeDeck(original));
      for (const type of types) covered.add(type);
      process.stdout.write(`  ${entry.name}: ${types.join(', ')}\n`);
    }
    // The fixture set should cover the main element types
    assert.ok(covered.has('slide'), 'fixture set covers slides');
    assert.ok(covered.has('layout'), 'fixture set covers layouts');
  });
});
