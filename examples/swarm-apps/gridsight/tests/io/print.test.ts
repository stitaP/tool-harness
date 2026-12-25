// Tests for PDF-ready HTML print view export (US0029).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Sheet } from '../../src/grid/sheet.mjs';
import { generatePrintHTML, formatPrintValue } from '../../src/io/print.ts';

function sampleSheet() {
  const sheet = new Sheet('sheet-1', 'Report');
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 3; col += 1) sheet.setCell(row, col, `R${row + 1}C${col + 1}`);
  }
  return sheet;
}

test('generatePrintHTML renders every cell in a 3-column, 5-row table', () => {
  const html = generatePrintHTML(sampleSheet());
  assert.match(html, /^<!doctype html>/);
  assert.equal((html.match(/<tr data-row=/g) ?? []).length, 5);
  assert.equal((html.match(/<t[dh] scope=/g) ?? []).length, 15);
  assert.equal((html.match(/<col style=/g) ?? []).length, 3);
  assert.ok(html.includes('<thead>'));
  assert.ok(html.includes('<tbody>'));
  assert.ok(html.includes('R5C3'));
});

test('date, currency and percent number formats produce display text', () => {
  const sheet = new Sheet('formats', 'Formats');
  sheet.setCell(0, 0, 45310, { numberFormat: 'mm/dd/yyyy' });
  sheet.setCell(0, 1, 1234.5, { numberFormat: '$#,##0.00' });
  sheet.setCell(0, 2, 0.125, { numberFormat: '0.0%' });
  const html = generatePrintHTML(sheet);
  assert.ok(html.includes('01/15/2024'));
  assert.ok(html.includes('$1,234.50'));
  assert.ok(html.includes('12.5%'));
  assert.equal(formatPrintValue(45310, 'mm/dd/yyyy'), '01/15/2024');
});

test('A4 landscape and custom margins are emitted in the @page rule', () => {
  const html = generatePrintHTML(sampleSheet(), {
    pageSize: 'A4',
    orientation: 'landscape',
    margins: { top: '1cm', right: '2cm', bottom: '3cm', left: '4cm' },
  });
  assert.match(html, /@page \{ size: A4 landscape; margin: 1cm 2cm 3cm 4cm; \}/);
});

test('Letter portrait defaults to 2cm margins', () => {
  const html = generatePrintHTML(sampleSheet(), { pageSize: 'Letter', orientation: 'portrait' });
  assert.match(html, /@page \{ size: Letter portrait; margin: 2cm 2cm 2cm 2cm; \}/);
});

test('print CSS repeats headers and avoids splitting rows', () => {
  const html = generatePrintHTML(sampleSheet(), { repeatHeaders: true });
  assert.match(html, /thead \{ display: table-header-group; \}/);
  assert.match(html, /tr \{ page-break-inside: avoid; break-inside: avoid; \}/);
  assert.match(html, /@media print \{[\s\S]*\.no-print \{ display: none; \}/);
  assert.equal((html.match(/<th scope="col">/g) ?? []).length, 3);
});

test('repeatHeaders=false puts all rows in tbody', () => {
  const html = generatePrintHTML(sampleSheet(), { repeatHeaders: false });
  assert.ok(!html.includes('<thead>'));
  assert.equal((html.match(/<td scope="row">/g) ?? []).length, 15);
});

test('showGridlines controls table borders and the gridlines marker', () => {
  const visible = generatePrintHTML(sampleSheet(), { showGridlines: true });
  const hidden = generatePrintHTML(sampleSheet(), { showGridlines: false });
  assert.match(visible, /th, td \{ border: 1px solid #b7b7b7;/);
  assert.ok(visible.includes('data-gridlines="true"'));
  assert.match(hidden, /th, td \{ border: 0;/);
  assert.ok(hidden.includes('data-gridlines="false"'));
});

test('HTML-sensitive sheet names and values are escaped', () => {
  const sheet = new Sheet('safe', '<Report & "Totals">');
  sheet.setCell(0, 0, '<script>alert("x")</script>&');
  const html = generatePrintHTML(sheet);
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;'));
  assert.ok(html.includes('&lt;Report &amp; &quot;Totals&quot;&gt;'));
});

test('column widths use eight pixels per character and explicit widths', () => {
  const sheet = new Sheet('widths', 'Widths');
  sheet.setCell(0, 0, '1234567890');
  const automatic = generatePrintHTML(sheet);
  assert.ok(automatic.includes('<col style="width:80px">'));
  const explicit = generatePrintHTML(sheet, { columnWidths: [12] });
  assert.ok(explicit.includes('<col style="width:96px">'));
});

// Real HTTP coverage for the existing workbook export endpoint.
const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us0029-'));
process.env.GRIDSIGHT_DB_PATH = join(tmpDir, 'test.db');
const { createServer } = await import('../../server.mjs');

test('GET export?format=print returns the selected sheet as an HTML attachment', async (t) => {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    rmSync(tmpDir, { recursive: true, force: true });
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const created = await fetch(`${base}/api/workbooks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Print export' }),
  });
  assert.equal(created.status, 201);
  const workbook = await created.json();
  const imported = await fetch(`${base}/api/workbooks/${workbook.id}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ csv: 'Name,Amount\nAda,42\n', sheet: 'Sheet1' }),
  });
  assert.equal(imported.status, 200);

  const response = await fetch(`${base}/api/workbooks/${workbook.id}/export?format=print&sheet=Sheet1&pageSize=A4&orientation=landscape`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/html/);
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="print.html"');
  const html = await response.text();
  assert.match(html, /@page \{ size: A4 landscape;/);
  assert.ok(html.includes('Name'));
  assert.ok(html.includes('Ada'));
  assert.ok(html.includes('42'));
});
