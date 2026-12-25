import test from 'node:test';
import assert from 'node:assert/strict';

import { PageLayout, DEFAULT_PAGE_SIZE, DEFAULT_MARGINS } from '../../src/document/layout.ts';
import { Run } from '../../src/document/model.ts';

test('PageLayout defaults to A4 page size', () => {
  const layout = new PageLayout();
  assert.equal(layout.pageSize, 'A4');
});

test('PageLayout defaults to 1 inch margins', () => {
  const layout = new PageLayout();
  assert.deepEqual(layout.margins, DEFAULT_MARGINS);
  assert.equal(layout.margins.top, 1);
  assert.equal(layout.margins.right, 1);
  assert.equal(layout.margins.bottom, 1);
  assert.equal(layout.margins.left, 1);
});

test('PageLayout accepts Letter page size', () => {
  const layout = new PageLayout({ pageSize: 'Letter' });
  assert.equal(layout.pageSize, 'Letter');
});

test('PageLayout accepts custom margins', () => {
  const layout = new PageLayout({
    margins: { top: 0.5, right: 0.75, bottom: 0.5, left: 0.75 }
  });
  assert.equal(layout.margins.top, 0.5);
  assert.equal(layout.margins.right, 0.75);
  assert.equal(layout.margins.bottom, 0.5);
  assert.equal(layout.margins.left, 0.75);
});

test('PageLayout getMarginCSS returns correct CSS string', () => {
  const layout = new PageLayout({
    margins: { top: 1, right: 1, bottom: 1, left: 1 }
  });
  assert.equal(layout.getMarginCSS(), '1in 1in 1in 1in');
});

test('PageLayout getPageCSS returns @page rule with size and margin', () => {
  const layout = new PageLayout({
    pageSize: 'A4',
    margins: { top: 1, right: 1, bottom: 1, left: 1 }
  });
  const css = layout.getPageCSS();
  assert.ok(css.includes('@page'));
  assert.ok(css.includes('A4'));
  assert.ok(css.includes('margin: 1in 1in 1in 1in'));
});

test('PageLayout getPageCSS for Letter page size', () => {
  const layout = new PageLayout({
    pageSize: 'Letter',
    margins: { top: 0.75, right: 0.75, bottom: 0.75, left: 0.75 }
  });
  const css = layout.getPageCSS();
  assert.ok(css.includes('Letter'));
  assert.ok(css.includes('margin: 0.75in 0.75in 0.75in 0.75in'));
});

test('PageLayout default pageNumberFormat is arabic', () => {
  const layout = new PageLayout();
  assert.equal(layout.pageNumberFormat, 'arabic');
});

test('PageLayout accepts custom pageNumberFormat', () => {
  const layout = new PageLayout({ pageNumberFormat: 'roman' });
  assert.equal(layout.pageNumberFormat, 'roman');
});

test('PageLayout formatPageNumber returns arabic numbers', () => {
  const layout = new PageLayout({ pageNumberFormat: 'arabic' });
  assert.equal(layout.formatPageNumber(1), '1');
  assert.equal(layout.formatPageNumber(10), '10');
  assert.equal(layout.formatPageNumber(100), '100');
});

test('PageLayout formatPageNumber returns roman numerals', () => {
  const layout = new PageLayout({ pageNumberFormat: 'roman' });
  assert.equal(layout.formatPageNumber(1), 'I');
  assert.equal(layout.formatPageNumber(5), 'V');
  assert.equal(layout.formatPageNumber(10), 'X');
  assert.equal(layout.formatPageNumber(4), 'IV');
  assert.equal(layout.formatPageNumber(9), 'IX');
});

test('PageLayout formatPageNumber returns upper-alpha', () => {
  const layout = new PageLayout({ pageNumberFormat: 'upper-alpha' });
  assert.equal(layout.formatPageNumber(1), 'A');
  assert.equal(layout.formatPageNumber(2), 'B');
  assert.equal(layout.formatPageNumber(26), 'Z');
  assert.equal(layout.formatPageNumber(27), 'AA');
});

test('PageLayout formatPageNumber returns lower-alpha', () => {
  const layout = new PageLayout({ pageNumberFormat: 'lower-alpha' });
  assert.equal(layout.formatPageNumber(1), 'a');
  assert.equal(layout.formatPageNumber(2), 'b');
  assert.equal(layout.formatPageNumber(26), 'z');
  assert.equal(layout.formatPageNumber(27), 'aa');
});

test('PageLayout default headers and footers are empty arrays', () => {
  const layout = new PageLayout();
  assert.deepEqual(layout.headerLeft, []);
  assert.deepEqual(layout.headerCenter, []);
  assert.deepEqual(layout.headerRight, []);
  assert.deepEqual(layout.footerLeft, []);
  assert.deepEqual(layout.footerCenter, []);
  assert.deepEqual(layout.footerRight, []);
});

test('PageLayout accepts header and footer content', () => {
  const header = [new Run('Header Text', { bold: true })];
  const footer = [new Run('Page {pageNumber}', {})];
  const layout = new PageLayout({
    headerCenter: header,
    footerRight: footer
  });
  assert.equal(layout.headerCenter[0].text, 'Header Text');
  assert.equal(layout.footerRight[0].text, 'Page {pageNumber}');
});

test('PageLayout toJSON serializes all properties', () => {
  const layout = new PageLayout({
    pageSize: 'Letter',
    margins: { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 },
    pageNumberFormat: 'roman'
  });
  const json = layout.toJSON();
  assert.equal(json.pageSize, 'Letter');
  assert.deepEqual(json.margins, { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 });
  assert.equal(json.pageNumberFormat, 'roman');
});

test('PageLayout fromJSON deserializes correctly', () => {
  const data = {
    pageSize: 'A4' as const,
    margins: { top: 1, right: 1, bottom: 1, left: 1 },
    headerLeft: [],
    headerCenter: [],
    headerRight: [],
    footerLeft: [],
    footerCenter: [],
    footerRight: [],
    pageNumberFormat: 'arabic' as const
  };
  const layout = PageLayout.fromJSON(data);
  assert.equal(layout.pageSize, 'A4');
  assert.equal(layout.pageNumberFormat, 'arabic');
});

test('PageLayout round-trips through JSON', () => {
  const original = new PageLayout({
    pageSize: 'Letter',
    margins: { top: 0.75, right: 0.75, bottom: 0.75, left: 0.75 },
    pageNumberFormat: 'upper-alpha'
  });
  const restored = PageLayout.fromJSON(original.toJSON());
  assert.equal(restored.pageSize, original.pageSize);
  assert.deepEqual(restored.margins, original.margins);
  assert.equal(restored.pageNumberFormat, original.pageNumberFormat);
});

test('Set margins 1in, verify @page margin in print CSS', () => {
  const layout = new PageLayout({
    margins: { top: 1, right: 1, bottom: 1, left: 1 }
  });
  const css = layout.getPageCSS();
  assert.ok(css.includes('margin: 1in 1in 1in 1in'), 'CSS should contain 1in margins');
});

test('Header center "My Doc", footer right page number', () => {
  const layout = new PageLayout({
    headerCenter: [new Run('My Doc')],
    footerRight: [new Run('{pageNumber}')]
  });
  assert.equal(layout.headerCenter[0].text, 'My Doc');
  assert.equal(layout.footerRight[0].text, '{pageNumber}');
});