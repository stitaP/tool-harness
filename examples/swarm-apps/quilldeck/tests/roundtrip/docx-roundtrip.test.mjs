// US0436: round-trip fidelity tests for the .docx import/export adapters.
//
// Each fixture is imported, exported, re-imported and the two document models are
// compared after normalising away non-semantic differences (relationship ids, zip
// timestamps, revision save ids / rsids).
//
// Run with: node --test tests/roundtrip/docx-roundtrip.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { importDocx, exportDocx } from '../../src/import/docx-import.mjs';
import {
  Heading,
  Image,
  ListItem,
  PageBreak,
  Paragraph,
  Table,
} from '../../src/document/model.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const FIXTURE_DIR = path.join(ROOT, 'tests', 'fixtures', 'docx');
const GENERATOR = path.join(ROOT, 'scripts', 'make-docx-fixtures.mjs');
const MANIFEST = path.join(FIXTURE_DIR, 'manifest.json');

// ---------------------------------------------------------------------------
// Normalisation helpers
// ---------------------------------------------------------------------------

/** Strip non-semantic markers (rsid / revision ids / relationship ids) from XML. */
export function normalizeXml(xml) {
  return String(xml)
    .replace(/\sw:rsid[A-Za-z]*="[^"]*"/g, '')
    .replace(/\sw:id="[^"]*"/g, '')
    .replace(/\sr:(?:id|embed)="[^"]*"/g, '')
    .replace(/\s(?:w:)?date="[^"]*"/g, '');
}

function normalizeFormatting(formatting = {}) {
  const out = {};
  for (const key of ['bold', 'italic', 'underline', 'font', 'size', 'color']) {
    if (formatting[key] !== undefined) out[key] = formatting[key];
  }
  return out;
}

function normalizeRuns(runs = []) {
  return runs.map((run) => ({
    type: 'run',
    text: run.text,
    formatting: normalizeFormatting(run.formatting),
  }));
}

/**
 * Convert a document model into a plain, comparable structure.
 * Image blobs are represented by a sha256 digest so that binary payload equality is
 * checked without embedding megabytes into the assertion output.
 */
export function normalizeDocument(document) {
  return {
    type: 'document',
    elements: (document?.elements ?? []).map((el) => normalizeElement(el)),
  };
}

function normalizeElement(el) {
  if (el instanceof Heading) {
    return { type: 'heading', level: el.level, runs: normalizeRuns(el.runs) };
  }
  if (el instanceof ListItem) {
    return {
      type: 'listItem',
      level: el.level,
      ordered: el.ordered,
      startNumber: el.startNumber ?? null,
      content: normalizeElement(el.content),
    };
  }
  if (el instanceof Table) {
    return {
      type: 'table',
      rows: (el.rows ?? []).map((row) => ({
        type: 'tableRow',
        cells: (row.cells ?? []).map((cell) => ({
          type: 'tableCell',
          colspan: cell.colspan,
          rowspan: cell.rowspan,
          content: (cell.content ?? []).map((p) => normalizeElement(p)),
        })),
      })),
    };
  }
  if (el instanceof Image) {
    return {
      type: 'image',
      src: el.src,
      alt: el.alt ?? null,
      width: el.width ?? null,
      height: el.height ?? null,
      contentType: el.contentType ?? null,
      blobSha256: el.blob ? createHash('sha256').update(Buffer.from(el.blob)).digest('hex') : null,
    };
  }
  if (el instanceof PageBreak) {
    return { type: 'pageBreak' };
  }
  if (el instanceof Paragraph) {
    return { type: 'paragraph', runs: normalizeRuns(el.runs) };
  }
  throw new Error(`normalizeElement: unsupported element ${el?.constructor?.name ?? String(el)}`);
}

/** Top-level element type names present in a normalised document. */
export function elementTypes(normalized) {
  return [...new Set(normalized.elements.map((element) => element.type))].sort();
}

/** Every element type present, including nested list content and table cell content. */
export function allElementTypes(normalized) {
  const types = new Set();
  const walk = (element) => {
    if (!element) return;
    types.add(element.type);
    if (element.type === 'listItem') walk(element.content);
    if (element.type === 'table') {
      for (const row of element.rows) {
        for (const cell of row.cells) {
          for (const p of cell.content) walk(p);
        }
      }
    }
  };
  for (const element of normalized.elements) walk(element);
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
  assert.ok(existsSync(file), `fixture ${name} exists (run: node scripts/make-docx-fixtures.mjs)`);
  return readFileSync(file);
}

/** Import → export → re-import and compare the two document models. */
async function roundTrip(name) {
  const original = await importDocx(readFixture(name));
  const buffer = await exportDocx(original);
  assert.ok(buffer && buffer.length > 0, `exportDocx produced a non-empty buffer for ${name}`);
  const reimported = await importDocx(buffer);
  return { original, buffer, reimported };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('docx round-trip fidelity', () => {
  it('has the fixture generator script and a matching manifest', () => {
    assert.ok(existsSync(GENERATOR), 'scripts/make-docx-fixtures.mjs exists');
    assert.ok(existsSync(MANIFEST), 'tests/fixtures/docx/manifest.json exists');
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
    assert.ok(Array.isArray(manifest.fixtures) && manifest.fixtures.length >= 8);
    for (const entry of manifest.fixtures) {
      const file = fixturePath(entry.name);
      assert.ok(existsSync(file), `manifest fixture ${entry.name} exists on disk`);
      const bytes = readFileSync(file);
      assert.strictEqual(bytes.length, entry.bytes, `${entry.name} size matches the manifest`);
      assert.strictEqual(
        createHash('sha256').update(bytes).digest('hex'),
        entry.sha256,
        `${entry.name} checksum matches the manifest`,
      );
    }
  });

  it('headings.docx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('headings.docx');
    const before = normalizeDocument(original);
    const after = normalizeDocument(reimported);
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(elementTypes(before), ['heading', 'paragraph']);
    assert.deepStrictEqual(
      before.elements.filter((e) => e.type === 'heading').map((e) => e.level),
      [1, 2, 3],
    );
  });

  it('lists.docx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('lists.docx');
    const before = normalizeDocument(original);
    const after = normalizeDocument(reimported);
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(elementTypes(before), ['listItem']);
    const items = before.elements.filter((e) => e.type === 'listItem');
    assert.deepStrictEqual(
      items.map((e) => [e.level, e.ordered]),
      [
        [1, true],
        [2, true],
        [1, false],
        [1, false],
      ],
    );
  });

  it('table-image.docx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('table-image.docx');
    const before = normalizeDocument(original);
    const after = normalizeDocument(reimported);
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(elementTypes(before), ['image', 'table']);
    const table = before.elements.find((e) => e.type === 'table');
    assert.strictEqual(table.rows.length, 2);
    assert.strictEqual(table.rows[0].cells.length, 2);
    const image = before.elements.find((e) => e.type === 'image');
    assert.ok(image.blobSha256, 'image payload is preserved through the round-trip');
  });

  it('page-breaks.docx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('page-breaks.docx');
    const before = normalizeDocument(original);
    const after = normalizeDocument(reimported);
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(elementTypes(before), ['pageBreak', 'paragraph']);
    assert.strictEqual(before.elements.filter((e) => e.type === 'pageBreak').length, 1);
  });

  it('styles.docx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('styles.docx');
    const before = normalizeDocument(original);
    const after = normalizeDocument(reimported);
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(elementTypes(before), ['heading', 'paragraph']);
    const formatted = before.elements.find(
      (e) => e.type === 'paragraph' && e.runs.some((r) => r.formatting.bold),
    );
    assert.ok(formatted, 'bold formatting survives the round-trip');
    assert.strictEqual(formatted.runs[0].formatting.bold, true);
  });

  it('track-changes.docx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('track-changes.docx');
    const before = normalizeDocument(original);
    const after = normalizeDocument(reimported);
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(elementTypes(before), ['paragraph']);
    const text = before.elements.map((e) => e.runs.map((r) => r.text).join('')).join(' ');
    assert.match(text, /tracked insertion/);
    assert.doesNotMatch(text, /removed text/);
  });

  it('comments.docx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('comments.docx');
    const before = normalizeDocument(original);
    const after = normalizeDocument(reimported);
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(elementTypes(before), ['paragraph']);
    const text = before.elements.map((e) => e.runs.map((r) => r.text).join('')).join(' ');
    assert.match(text, /Commented paragraph/);
  });

  it('combined.docx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('combined.docx');
    const before = normalizeDocument(original);
    const after = normalizeDocument(reimported);
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(elementTypes(before), [
      'heading',
      'image',
      'listItem',
      'pageBreak',
      'paragraph',
      'table',
    ]);
  });

  it('empty.docx → model equality after round-trip', async () => {
    const { original, reimported } = await roundTrip('empty.docx');
    assert.deepStrictEqual(normalizeDocument(reimported), normalizeDocument(original));
    assert.deepStrictEqual(normalizeDocument(original).elements, []);
  });

  it('reports the element types covered by the fixture set', async () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
    const covered = new Set();
    for (const entry of manifest.fixtures) {
      const { original } = await roundTrip(entry.name);
      const types = allElementTypes(normalizeDocument(original));
      for (const type of types) covered.add(type);
      process.stdout.write(`  ${entry.name}: ${types.join(', ')}\n`);
    }
    assert.deepStrictEqual(
      [...covered].sort(),
      ['heading', 'image', 'listItem', 'pageBreak', 'paragraph', 'table'],
      'the fixture set covers every supported element type',
    );
  });
});
