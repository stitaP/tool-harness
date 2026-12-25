// Unit tests for the minimal XLSX writer (US0097).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createXlsx, createZip } from '../../src/sheets/xlsx.mjs';

test('createZip produces a zip archive', () => {
  const zip = createZip([{ name: 'a.txt', data: 'hello' }]);
  assert.equal(zip.subarray(0, 2).toString('latin1'), 'PK');
  assert.ok(zip.includes(Buffer.from('a.txt', 'utf8')));
});

test('createXlsx writes a workbook with sheets and cells', () => {
  const buffer = createXlsx([
    {
      name: 'Sheet1',
      cells: [
        { row: 1, col: 1, value: 'Name', formula: null },
        { row: 2, col: 1, value: 'John', formula: null },
        { row: 1, col: 3, value: 42, formula: '=1+41' },
      ],
    },
  ]);
  assert.equal(buffer.subarray(0, 2).toString('latin1'), 'PK');
  const text = buffer.toString('latin1');
  assert.ok(text.includes('xl/workbook.xml'));
  assert.ok(text.includes('xl/worksheets/sheet1.xml'));
  assert.ok(text.includes('Name'));
  assert.ok(text.includes('<v>42</v>'));
});
