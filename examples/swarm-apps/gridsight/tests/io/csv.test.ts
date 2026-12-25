// Tests for the CSV/TSV parser and serializer (US0027).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseCSV, serializeCSV, detectDelimiter } from '../../src/io/csv.ts';

test('parseCSV splits plain rows and columns', () => {
  assert.deepEqual(parseCSV('a,b,c\n1,2,3'), [['a', 'b', 'c'], ['1', '2', '3']]);
  assert.deepEqual(parseCSV('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
});

test('parseCSV handles quoted fields containing the delimiter', () => {
  assert.deepEqual(parseCSV('"a,b",c'), [['a,b', 'c']]);
});

test('parseCSV handles escaped quotes', () => {
  assert.deepEqual(parseCSV('"""'), [['"']]);
  assert.deepEqual(parseCSV('""hello""'), [['"hello"']]);
  assert.deepEqual(parseCSV('"a""b",c'), [['a"b', 'c']]);
});

test('parseCSV handles embedded newlines in quoted fields', () => {
  assert.deepEqual(parseCSV('"line1\nline2",b'), [['line1\nline2', 'b']]);
});

test('parseCSV keeps empty fields', () => {
  assert.deepEqual(parseCSV('a,,b'), [['a', '', 'b']]);
  assert.deepEqual(parseCSV('a,b\n'), [['a', 'b']]);
});

test('parseCSV accepts a tab delimiter', () => {
  assert.deepEqual(parseCSV('a\tb\n1\t2', '\t'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCSV('a\tb', { delimiter: '\t' }), [['a', 'b']]);
});

test('serializeCSV quotes fields containing the delimiter', () => {
  assert.equal(serializeCSV([['a,b', 'c']]), '"a,b",c');
});

test('serializeCSV quotes fields containing quotes and newlines', () => {
  assert.equal(serializeCSV([['say "hi"']]), '"say ""hi"""');
  assert.equal(serializeCSV([['line1\nline2']]), '"line1\nline2"');
});

test('serializeCSV uses tab for TSV', () => {
  assert.equal(serializeCSV([['a', 'b']], '\t'), 'a\tb');
  assert.equal(serializeCSV([['a\tb', 'c']], '\t'), '"a\tb"\tc');
});

test('serializeCSV round-trips through parseCSV', () => {
  const rows = [
    ['name', 'note'],
    ['Ada', 'likes "math"'],
    ['Bob', 'line1\nline2'],
    ['Eve', 'plain'],
  ];
  const text = serializeCSV(rows);
  assert.deepEqual(parseCSV(text), rows);
});

test('detectDelimiter finds tabs, pipes, commas and semicolons', () => {
  assert.equal(detectDelimiter('a\tb\tc'), '\t');
  assert.equal(detectDelimiter('a|b|c'), '|');
  assert.equal(detectDelimiter('a,b,c'), ',');
  assert.equal(detectDelimiter('a;b;c'), ';');
});

test('detectDelimiter ignores delimiters inside quoted fields', () => {
  assert.equal(detectDelimiter('"a,b",c,d'), ',');
});

// ---------------------------------------------------------------------------
// API tests: multipart import and export of the active sheet.
// ---------------------------------------------------------------------------

const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us0027-'));
process.env.GRIDSIGHT_DB_PATH = join(tmpDir, 'test.db');

const { createServer } = await import('../../server.mjs');

function multipartBody(filename: string, content: string): { body: string; contentType: string } {
  const boundary = '----gridsightUS0027Boundary';
  const body = [
    `--${boundary}`,
    `Content-Disposition: form-data; name="file"; filename="${filename}"`,
    'Content-Type: text/csv',
    '',
    content,
    `--${boundary}--`,
    '',
  ].join('\r\n');
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

test('POST /api/workbooks/:id/import accepts multipart CSV and names the sheet from the filename', async (t) => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(tmpDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  const created = await fetch(`${base}/api/workbooks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Multipart import' }),
  });
  assert.equal(created.status, 201);
  const workbook = await created.json();

  const { body, contentType } = multipartBody('sales.csv', 'a,b\n1,2\n');
  const imported = await fetch(`${base}/api/workbooks/${workbook.id}/import`, {
    method: 'POST',
    headers: { 'content-type': contentType },
    body,
  });
  assert.equal(imported.status, 200);
  const importedBody = await imported.json();
  assert.equal(importedBody.sheet.name, 'sales');
  assert.equal(importedBody.rows, 2);
  assert.equal(importedBody.cols, 2);

  const data = await (await fetch(`${base}/api/workbooks/${workbook.id}/data`)).json();
  assert.equal(data.sheets.length, 1);
  assert.equal(data.sheets[0].name, 'sales');
  assert.equal(data.sheets[0].cells.length, 4);
});

test('GET /api/workbooks/:id/export returns text/csv for the active sheet and text/tab-separated-values for tsv', async (t) => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(tmpDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  const created = await fetch(`${base}/api/workbooks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Export' }),
  });
  const workbook = await created.json();

  const { body, contentType } = multipartBody('data.csv', 'a,b\n1,2\n');
  await fetch(`${base}/api/workbooks/${workbook.id}/import`, {
    method: 'POST',
    headers: { 'content-type': contentType },
    body,
  });

  const csvRes = await fetch(`${base}/api/workbooks/${workbook.id}/export?format=csv`);
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get('content-type') ?? '', /text\/csv/);
  const csvText = await csvRes.text();
  assert.match(csvText, /a,b/);
  assert.match(csvText, /1,2/);

  const tsvRes = await fetch(`${base}/api/workbooks/${workbook.id}/export?format=tsv`);
  assert.equal(tsvRes.status, 200);
  assert.match(tsvRes.headers.get('content-type') ?? '', /text\/tab-separated-values/);
  const tsvText = await tsvRes.text();
  assert.match(tsvText, /a\tb/);
  assert.match(tsvText, /1\t2/);
});
