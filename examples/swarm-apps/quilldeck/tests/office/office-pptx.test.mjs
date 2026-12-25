// Unit tests for office-pptx.mjs parsePptx and writePptx
import { parsePptx, writePptx } from '../../src/office/office-pptx.mjs';
import JSZip from 'jszip';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('office-pptx', () => {
  it('parsePptx on minimal .pptx returns slide deck model with slides', async () => {
    // Create a minimal .pptx buffer
    const zip = new JSZip();
    zip.file(
      'ppt/presentation.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sld><p:cSld><p:nvCSpPr><p:cNvPr name="Slide 1 Title"/></p:cNvCSp><p:blipFill><a:blip/></a:blipFill></p:cSld></p:sld></p:presentation>',
    );
    zip.file(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation+xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation+xml"/></Types>',
    );
    zip.file(
      'ppt/_rels/presentation.xml.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/presentationml/2006/relationships/slide" Target="ppt/slides/slide1.xml"/></Relationships>',
    );
    zip.file(
      'ppt/slides/slide1.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:nvCSpPr><p:cNvPr name="Slide 1 Title"/></p:cNvCSp><p:blipFill><a:blip/></a:blipFill></p:cSld></p:sld>',
    );
    zip.file(
      'ppt/slideMasters/slideMaster1.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:sldMaster xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/><p:cSld><p:nvCSpPr><p:cNvPr name="Slide Master 1"/></p:cNvCSp></p:cSld></p:sldMaster>',
    );
    zip.file(
      'ppt/slideLayouts/slideLayout1.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/><p:cSld><p:nvCSpPr><p:cNvPr name="Title Slide Layout"/></p:cNvCSp></p:cSld></p:cSld>',
    );
    const buffer = await zip.generateAsync({ type: 'uint8array' });

    const deck = await parsePptx(buffer);
    assert.strictEqual(deck.slides.length, 1, 'Should find exactly 1 slide');
    assert.strictEqual(
      deck.slides[0].name,
      'Slide 1 Title',
      'Slide name should be "Slide 1 Title"',
    );
  });

  it('writePptx on that model produces semantically equivalent .pptx', async () => {
    const zip = new JSZip();
    zip.file(
      'ppt/presentation.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sld><p:cSld><p:nvCSpPr><p:cNvPr name="Slide 1 Title"/></p:cNvCSp><p:blipFill><a:blip/></a:blipFill></p:cSld></p:sld></p:presentation>',
    );
    zip.file(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation+xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation+xml"/></Types>',
    );
    zip.file(
      'ppt/_rels/presentation.xml.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/presentationml/2006/relationships/slide" Target="ppt/slides/slide1.xml"/></Relationships>',
    );
    zip.file(
      'ppt/slides/slide1.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:nvCSpPr><p:cNvPr name="Slide 1 Title"/></p:cNvCSp><p:blipFill><a:blip/></a:blipFill></p:cSld></p:sld>',
    );
    zip.file(
      'ppt/slideMasters/slideMaster1.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:sldMaster xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/><p:cSld><p:nvCSpPr><p:cNvPr name="Slide Master 1"/></p:cNvCSp></p:cSld></p:sldMaster>',
    );
    zip.file(
      'ppt/slideLayouts/slideLayout1.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/><p:cSld><p:nvCSpPr><p:cNvPr name="Title Slide Layout"/></p:cNvCSp></p:cSld></p:cSld>',
    );
    const originalBuffer = await zip.generateAsync({ type: 'uint8array' });

    const deck = await parsePptx(originalBuffer);
    const roundtrippedBuffer = await writePptx(deck);
    assert.ok(
      roundtrippedBuffer.length > 0,
      'writePptx should produce a non-empty buffer',
    );

    const roundtripDeck = await parsePptx(roundtrippedBuffer);
    assert.strictEqual(
      roundtripDeck.slides.length,
      1,
      'Roundtripped deck should have 1 slide',
    );
    assert.strictEqual(
      roundtripDeck.slides[0].name,
      'Slide 1 Title',
      'Roundtripped slide name should match',
    );
  });
});
