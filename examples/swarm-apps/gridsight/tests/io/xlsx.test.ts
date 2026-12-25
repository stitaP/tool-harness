import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { ZipArchive } from '../../src/io/zip.ts';
import { parseXML, serializeXML } from '../../src/io/xml.ts';
import { XLSXReader, readXLSX } from '../../src/io/xlsx.ts';
import { createZip, createXlsx } from '../../src/sheets/xlsx.mjs';
import { createWorkbookHandlers } from '../../src/api/workbooks.mjs';

const CONTENT_TYPES = `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`;
const ROOT_RELS = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

function fixture({ sheetXml, sharedStrings = [], styles = '', sheetName = 'Data', deflate = false }) {
  const workbook = `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const workbookRels = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  const entries = [
    { name: '[Content_Types].xml', data: CONTENT_TYPES },
    { name: '_rels/.rels', data: ROOT_RELS },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
    { name: 'xl/worksheets/sheet1.xml', data: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetXml}</sheetData></worksheet>` },
  ];
  if (sharedStrings.length) {
    entries.push({ name: 'xl/sharedStrings.xml', data: `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${sharedStrings.map((value) => `<si><t>${value}</t></si>`).join('')}</sst>` });
  }
  if (styles) entries.push({ name: 'xl/styles.xml', data: styles });
  const stored = createZip(entries);
  if (!deflate) return stored;

  // Recompress every local entry while retaining valid ZIP offsets and CRCs.
  const compressedEntries = [];
  let cursor = 0;
  while (stored.readUInt32LE(cursor) === 0x04034b50) {
    const nameLength = stored.readUInt16LE(cursor + 26);
    const extraLength = stored.readUInt16LE(cursor + 28);
    const size = stored.readUInt32LE(cursor + 18);
    const name = stored.toString('utf8', cursor + 30, cursor + 30 + nameLength);
    const data = stored.subarray(cursor + 30 + nameLength + extraLength, cursor + 30 + nameLength + extraLength + size);
    compressedEntries.push({ name, data: deflateRawSync(data) });
    cursor += 30 + nameLength + extraLength + size;
  }
  // The fixture writer's public ZIP output is covered separately; use a small
  // standards-compliant deflated archive builder here to exercise method 8.
  const chunks = [];
  const central = [];
  let offset = 0;
  for (let i = 0; i < entries.length; i += 1) {
    const original = entries[i];
    const compressed = compressedEntries[i].data;
    const name = Buffer.from(original.name);
    const plain = Buffer.from(original.data);
    let crc = 0xffffffff;
    for (const byte of plain) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(plain.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, compressed);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(20, 6);
    header.writeUInt16LE(8, 10); header.writeUInt32LE(crc, 16); header.writeUInt32LE(compressed.length, 20);
    header.writeUInt32LE(plain.length, 24); header.writeUInt16LE(name.length, 28); header.writeUInt32LE(offset, 42);
    central.push(header, name);
    offset += local.length + name.length + compressed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, directory, end]);
}

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

test('ZIP reads stored and deflated entries and XML round-trips entities', () => {
  const stored = createZip([{ name: 'hello.txt', data: 'hello' }]);
  assert.equal(Buffer.from(ZipArchive.readEntries(stored).get('hello.txt')).toString(), 'hello');
  const deflated = fixture({ sheetXml: '', deflate: true });
  assert.ok(ZipArchive.readEntries(deflated).has('xl/workbook.xml'));
  const document = parseXML('<root><value>A &amp; B</value></root>');
  assert.equal(document.documentElement.tagName, 'root');
  assert.match(serializeXML(document), /A &amp; B/);
});

test('reads numbers, inline strings and formulas with cached values', () => {
  const buffer = fixture({ sheetXml: '<row r="1"><c r="A1"><v>1</v></c><c r="B1" t="inlineStr"><is><t>hello</t></is></c><c r="C1"><f>A1+1</f><v>2</v></c></row>' });
  const workbook = readXLSX(buffer);
  assert.equal(workbook.sheets.length, 1);
  assert.equal(workbook.sheets[0].name, 'Data');
  assert.equal(workbook.sheets[0].cells.length, 3);
  assert.equal(workbook.sheets[0].getCell('A1').value, 1);
  assert.equal(workbook.sheets[0].getCell('B1').value, 'hello');
  assert.equal(workbook.sheets[0].getCell('C1').formula, 'A1+1');
  assert.equal(workbook.sheets[0].getCell('C1').cachedValue, 2);
});

test('deduplicated shared strings retain SST index 0 in both cells', () => {
  const buffer = fixture({
    sharedStrings: ['foo'],
    sheetXml: '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>0</v></c></row>',
  });
  const workbook = new XLSXReader().read(buffer);
  assert.deepEqual(workbook.sharedStrings, ['foo']);
  assert.equal(workbook.sheets[0].getCell('A1').value, 'foo');
  assert.equal(workbook.sheets[0].getCell('B1').value, 'foo');
  assert.equal(workbook.sheets[0].getCell('A1').sharedStringIndex, 0);
  assert.equal(workbook.sheets[0].getCell('B1').sharedStringIndex, 0);
});

test('converts a styled Excel date serial to a local Date', () => {
  const styles = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="mm/dd/yyyy"/></numFmts><cellXfs count="1"><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>';
  const workbook = readXLSX(fixture({ styles, sheetXml: '<row r="1"><c r="A1" s="0"><v>45310</v></c></row>' }));
  const value = workbook.sheets[0].getCell('A1').value;
  assert.ok(value instanceof Date);
  assert.equal(value.getTime(), new Date(2024, 0, 15).getTime());
  assert.equal(workbook.sheets[0].getCell('A1').numberFormat, 'mm/dd/yyyy');
});

test('preserves SUM formula and cached value and reads booleans, errors and str', () => {
  const buffer = fixture({ sheetXml: '<row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c><c r="C1"><f>SUM(A1:B1)</f><v>3</v></c><c r="D1" t="b"><v>1</v></c><c r="E1" t="e"><v>#DIV/0!</v></c><c r="F1" t="str"><v>result</v></c></row>' });
  const sheet = readXLSX(buffer).sheets[0];
  assert.equal(sheet.getCell('C1').formula, 'SUM(A1:B1)');
  assert.equal(sheet.getCell('C1').cachedValue, 3);
  assert.equal(sheet.getCell('D1').value, true);
  assert.equal(sheet.getCell('E1').value, '#DIV/0!');
  assert.equal(sheet.getCell('F1').value, 'result');
});

test('reads deflated OOXML and files generated by the existing XLSX writer', () => {
  const deflated = readXLSX(fixture({ deflate: true, sheetXml: '<row r="1"><c r="A1"><v>42</v></c></row>' }));
  assert.equal(deflated.sheets[0].getCell('A1').value, 42);
  const generated = readXLSX(createXlsx([{ name: 'Generated', cells: [{ row: 1, col: 1, value: 7, formula: '3+4' }] }]));
  assert.equal(generated.sheets[0].name, 'Generated');
  assert.equal(generated.sheets[0].getCell('A1').formula, '3+4');
  assert.equal(generated.sheets[0].getCell('A1').cachedValue, 7);
});

test('POST import handler loads XLSX sheet names and cell values into a workbook', async () => {
  const rows = new Map([['book', { id: 'book', name: 'Imported', created_at: 'now', updated_at: 'now' }]]);
  const sheets = [];
  const cells = [];
  const db = {
    prepare(sql) {
      return {
        get(...args) {
          if (sql.includes('SELECT id FROM cells')) return undefined;
          if (sql.includes('FROM workbooks')) return rows.get(args[0]);
          if (sql.includes('workbook_id = ? AND name = ?')) return sheets.find((sheet) => sheet.workbook_id === args[0] && sheet.name === args[1]);
          return sheets.find((sheet) => sheet.id === args[0]);
        },
        run(...args) {
          if (sql.startsWith('DELETE FROM sheets')) sheets.splice(0);
          else if (sql.startsWith('INSERT INTO sheets')) sheets.push({ id: args[0], workbook_id: args[1], name: args[2], position: args[3] });
          else if (sql.startsWith('INSERT INTO cells')) cells.push({ id: args[0], sheet_id: args[1], row: Number(args[2]), col: Number(args[3]), value: args[4], formula: args[5] });
          return { changes: 1 };
        },
        all(id) {
          if (sql.includes('COUNT')) return [{ n: sheets.length }];
          if (sql.includes('FROM sheets')) return sheets.filter((sheet) => sheet.workbook_id === id);
          return cells.filter((cell) => cell.sheet_id === id).map(({ row, col, value, formula }) => ({ row, col, value, formula }));
        },
      };
    },
    exec() {},
  };
  // COUNT queries use get(), not all(), in the persistence helper.
  const originalPrepare = db.prepare;
  db.prepare = (sql) => {
    const statement = originalPrepare(sql);
    if (sql.includes('COUNT')) statement.get = (id) => ({ n: sheets.filter((sheet) => sheet.workbook_id === id).length });
    return statement;
  };
  const handlers = createWorkbookHandlers(db);
  const res = response();
  await handlers.importWorkbook({ params: { id: 'book' }, rawBody: fixture({ sheetName: 'Imported Sheet', sheetXml: '<row r="1"><c r="A1"><v>9</v></c><c r="B1" t="inlineStr"><is><t>hello</t></is></c></row>' }) }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.sheets[0].name, 'Imported Sheet');
  assert.equal(res.body.sheets[0].cells[0].value, 9);
  assert.equal(res.body.sheets[0].cells[1].value, 'hello');
});
