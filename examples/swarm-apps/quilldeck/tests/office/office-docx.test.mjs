// Unit tests for office-docx.mjs parseDocx and writeDocx
import { parseDocx, writeDocx } from '../../src/office/office-docx.mjs';
import JSZip from 'jszip';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('office-docx', () => {
  it('parseDocx on minimal .docx returns document model with paragraphs', async () => {
    // Create a minimal .docx buffer
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Hello World</w:t></w:r></w:p></w:document>',
    );
    zip.file(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    );
    zip.file(
      'word/_rels/document.xml.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    );
    zip.file(
      'docProps/core.xml',
      '<?xml version="1.0" encoding="UTF-8"?><core:properties xmlns:core="http://schemas.openxmlformats.org/officeDocument/2006/properties"></core:properties>',
    );
    zip.file(
      'docProps/app.xml',
      '<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://www.w3.org/2001/XMLSchema-string"><TotalTime>0</TotalTime><Pages>1</Pages><Words>1</Words><Characters>11</Characters></Properties>',
    );
    const buffer = await zip.generateAsync({ type: 'uint8array' });

    const model = await parseDocx(buffer);
    assert.strictEqual(
      model.paragraphs.length,
      1,
      'Should find exactly 1 paragraph',
    );
    assert.strictEqual(
      model.paragraphs[0].text,
      'Hello World',
      'Paragraph text should be "Hello World"',
    );
  });

  it('writeDocx on that model produces semantically equivalent .docx', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Hello World</w:t></w:r></w:p></w:document>',
    );
    zip.file(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    );
    zip.file(
      'word/_rels/document.xml.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    );
    zip.file(
      'docProps/core.xml',
      '<?xml version="1.0" encoding="UTF-8"?><core:properties xmlns:core="http://schemas.openxmlformats.org/officeDocument/2006/properties"></core:properties>',
    );
    zip.file(
      'docProps/app.xml',
      '<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://www.w3.org/2001/XMLSchema-string"><TotalTime>0</TotalTime><Pages>1</Pages><Words>1</Words><Characters>11</Characters></Properties>',
    );
    const originalBuffer = await zip.generateAsync({ type: 'uint8array' });

    const model = await parseDocx(originalBuffer);
    const roundtrippedBuffer = await writeDocx(model);
    assert.ok(
      roundtrippedBuffer.length > 0,
      'writeDocx should produce a non-empty buffer',
    );

    const roundtripModel = await parseDocx(roundtrippedBuffer);
    assert.strictEqual(
      roundtripModel.paragraphs.length,
      1,
      'Roundtripped document should have 1 paragraph',
    );
    assert.strictEqual(
      roundtripModel.paragraphs[0].text,
      'Hello World',
      'Roundtripped paragraph text should match',
    );
  });
});
