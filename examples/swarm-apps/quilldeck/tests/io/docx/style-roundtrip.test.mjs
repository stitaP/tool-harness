import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { Document, Paragraph, Run } from '../../../src/document/model.ts';
import {
  BUILTIN_STYLES,
  StyleRegistry,
} from '../../../src/editor/styles/registry.mjs';
import { exportDocx } from '../../../src/io/docx/export.mjs';
import { importDocx } from '../../../src/io/docx/import.mjs';
import {
  fromOOXML,
  stylesToOOXML,
  toOOXML,
} from '../../../src/io/docx/style-converter.mjs';

function documentWithStyles(styleRegistry) {
  return new Document(
    BUILTIN_STYLES.map((style) => {
      const paragraph = new Paragraph([new Run(style.name)]);
      paragraph.styleName = style.name;
      return paragraph;
    }),
  );
}

test('export writes seven style definitions and applies Heading1 to a paragraph', async () => {
  const styleRegistry = new StyleRegistry(BUILTIN_STYLES);
  const bytes = await exportDocx(documentWithStyles(styleRegistry), { styleRegistry });
  const zip = await JSZip.loadAsync(bytes);
  const styles = await zip.file('word/styles.xml').async('text');
  const document = await zip.file('word/document.xml').async('text');
  assert.equal((styles.match(/<w:style\b/g) ?? []).length, 7);
  assert.match(styles, /<w:style w:type="paragraph" w:styleId="Heading1">/);
  assert.match(styles, /<w:basedOn w:val="Normal"\/>/);
  assert.match(styles, /<w:next w:val="Normal"\/>/);
  assert.match(styles, /<w:latentStyles\b/);
  assert.match(document, /<w:pStyle w:val="Heading1"\/>/);
});

test('all seven built-in styles round-trip their formatting and applications', async () => {
  const styleRegistry = new StyleRegistry(BUILTIN_STYLES);
  const bytes = await exportDocx(documentWithStyles(styleRegistry), { styleRegistry });
  const imported = await importDocx(bytes);
  assert.equal(imported.styleRegistry.list().length, 7);
  assert.deepEqual(
    imported.elements.map((paragraph) => paragraph.styleName),
    BUILTIN_STYLES.map((style) => style.name),
  );
  for (const original of BUILTIN_STYLES) {
    const restored = imported.styleRegistry.get(original.name);
    for (const property of ['fontFamily', 'fontSize', 'color', 'alignment', 'lineSpacing'])
      assert.equal(restored[property], original[property], `${original.name}.${property}`);
    assert.deepEqual(restored.runProperties, original.runProperties);
    assert.equal(restored.basedOn, original.basedOn);
    assert.equal(restored.nextStyle, original.nextStyle);
  }
});

test('custom style basedOn Heading1 preserves and resolves inheritance', async () => {
  const styleRegistry = new StyleRegistry([
    ...BUILTIN_STYLES,
    {
      name: 'MyStyle',
      basedOn: 'Heading 1',
      nextStyle: 'Normal',
      color: '#AA1122',
      runProperties: { italic: true },
    },
  ]);
  const paragraph = new Paragraph([new Run('custom')]);
  paragraph.styleName = 'MyStyle';
  const imported = await importDocx(
    await exportDocx(new Document([paragraph]), { styleRegistry }),
  );
  const custom = imported.styleRegistry.get('MyStyle');
  assert.equal(custom.basedOn, 'Heading 1');
  assert.equal(custom.color, '#AA1122');
  const resolved = imported.styleRegistry.resolveInheritance(custom);
  assert.equal(resolved.fontSize, 28);
  assert.equal(resolved.fontFamily, 'Calibri');
  assert.equal(resolved.bold, true);
  assert.equal(resolved.italic, true);
  assert.equal(imported.elements[0].styleName, 'MyStyle');
});

test('import reads external custom styles and run character-style references', async () => {
  const styleRegistry = new StyleRegistry(BUILTIN_STYLES);
  const custom = fromOOXML(
    '<w:style w:type="paragraph" w:styleId="MyStyle"><w:name w:val="MyStyle"/><w:basedOn w:val="Heading1"/><w:rPr><w:color w:val="123456"/></w:rPr></w:style>',
  );
  styleRegistry.register(custom);
  const paragraph = new Paragraph([new Run('styled run')]);
  paragraph.styleName = 'MyStyle';
  paragraph.runs[0].styleName = 'Code';
  const bytes = await exportDocx(new Document([paragraph]), { styleRegistry });
  const zip = await JSZip.loadAsync(bytes);
  assert.match(
    await zip.file('word/document.xml').async('text'),
    /<w:rStyle w:val="Code"\/>/,
  );
  const imported = await importDocx(bytes);
  assert.equal(imported.elements[0].runs[0].styleName, 'Code');
  assert.equal(imported.styleRegistry.resolveInheritance('MyStyle').fontSize, 28);
});

test('converter emits explicit pPr/rPr properties without losing false toggles', () => {
  const xml = toOOXML({
    name: 'Plain Custom',
    basedOn: 'Normal',
    fontSize: 13,
    alignment: 'justify',
    lineSpacing: 1.5,
    runProperties: { bold: false, underline: true },
  });
  const style = fromOOXML(xml);
  assert.equal(style.fontSize, 13);
  assert.equal(style.alignment, 'justify');
  assert.equal(style.lineSpacing, 1.5);
  assert.deepEqual(style.runProperties, { bold: false, underline: true });
  assert.match(stylesToOOXML([style]), /w:styleId="PlainCustom"/);
});
