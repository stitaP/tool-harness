import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { createStoredZip, readZipEntries } from '../src/extractors/zip.mjs';
import { extractDocx, extractPptx } from '../src/extractors/office.mjs';
import { extractPdf } from '../src/extractors/pdf.mjs';
import { extractHtmlArticle, fetchAndExtractWebPage } from '../src/extractors/web.mjs';
import { extractAudioTranscript } from '../src/extractors/audio.mjs';
import { extractSource } from '../src/extractors/index.mjs';

function buildTestPdf(pages) {
  // Build a valid minimal PDF with uncompressed page 1 and FlateDecode page 2+.
  const objects = [];
  const pageIds = [];
  let nextId = 3;

  for (let i = 0; i < pages.length; i += 1) {
    const contentId = nextId++;
    const pageId = nextId++;
    pageIds.push(pageId);

    const streamStr = pages[i];
    const compress = i % 2 === 1;
    const streamBytes = compress ? deflateSync(Buffer.from(streamStr, 'latin1')) : Buffer.from(streamStr, 'latin1');
    const filter = compress ? ' /Filter /FlateDecode' : '';

    objects.push({
      id: contentId,
      data: Buffer.concat([
        Buffer.from(`${contentId} 0 obj\n<< /Length ${streamBytes.length}${filter} >>\nstream\n`, 'latin1'),
        streamBytes,
        Buffer.from('\nendstream\nendobj\n', 'latin1'),
      ]),
    });

    objects.push({
      id: pageId,
      data: Buffer.from(
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /Contents ${contentId} 0 R >>\nendobj\n`,
        'latin1',
      ),
    });
  }

  const catalog = Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1');
  const pagesObj = Buffer.from(
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`,
    'latin1',
  );

  objects.sort((a, b) => a.id - b.id);
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n', 'latin1'),
    catalog,
    pagesObj,
    ...objects.map((o) => o.data),
    Buffer.from('%%EOF\n', 'latin1'),
  ]);
}

describe('extractors', () => {
  it('reads stored ZIP entries accurately', () => {
    const zip = createStoredZip([
      { name: 'hello.txt', data: 'world' },
      { name: 'dir/nested.txt', data: 'nested content' },
    ]);
    const entries = readZipEntries(zip);
    assert.equal(entries.get('hello.txt').toString('utf8'), 'world');
    assert.equal(entries.get('dir/nested.txt').toString('utf8'), 'nested content');
  });

  it('extracts headings, paragraphs, and footnotes from .docx', () => {
    const docx = createStoredZip([
      {
        name: 'word/document.xml',
        data: `<?xml version="1.0"?>
          <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
            <w:body>
              <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Solar Overview</w:t></w:r></w:p>
              <w:p><w:r><w:t>Perovskite cells reached 26% efficiency in 2024.</w:t></w:r></w:p>
            </w:body>
          </w:document>`,
      },
      {
        name: 'word/footnotes.xml',
        data: `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Measured at NREL &amp; partners.</w:t></w:r></w:p></w:footnotes>`,
      },
    ]);

    const res = extractDocx(docx);
    assert.match(res.text, /# Solar Overview/);
    assert.match(res.text, /26% efficiency in 2024/);
    assert.match(res.text, /Measured at NREL & partners\./);
  });

  it('extracts slides in numeric order with speaker notes from .pptx', () => {
    const pptx = createStoredZip([
      {
        name: 'ppt/slides/slide2.xml',
        data: '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:t>Storage Costs</a:t></a:p><a:p><a:t>LFP batteries fell 40%.</a:t></a:p></p:sld>',
      },
      {
        name: 'ppt/slides/slide1.xml',
        data: '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:t>Grid Transition</a:t></a:p><a:p><a:t>Solar + storage leads new capacity.</a:t></a:p></p:sld>',
      },
      {
        name: 'ppt/notesSlides/notesSlide1.xml',
        data: '<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:t>Cite EIA 2025 report.</a:t></a:p></p:notes>',
      },
    ]);

    const res = extractPptx(pptx);
    assert.equal(res.slideCount, 2);
    const idx1 = res.text.indexOf('## Slide 1: Grid Transition');
    const idx2 = res.text.indexOf('## Slide 2: Storage Costs');
    assert.ok(idx1 !== -1 && idx2 !== -1 && idx1 < idx2);
    assert.match(res.text, /Speaker notes: Cite EIA 2025 report\./);
  });

  it('extracts multi-page text from uncompressed and FlateDecode PDFs', () => {
    const pdf = buildTestPdf([
      'BT /F1 12 Tf 72 720 Td (Page one: Geothermal energy \\(EGS\\)) Tj T* [(Baseload) -200 (power)] TJ ET',
      'BT /F1 12 Tf 72 720 Td <FEFF00480065006C006C006F> Tj T* (Compressed page two) Tj ET',
    ]);
    const res = extractPdf(pdf);
    assert.equal(res.pageCount, 2);
    assert.match(res.text, /## Page 1/);
    assert.match(res.text, /Geothermal energy \(EGS\)/);
    assert.match(res.text, /Baseload power/);
    assert.match(res.text, /## Page 2/);
    assert.match(res.text, /Hello/);
    assert.match(res.text, /Compressed page two/);
  });

  it('extracts readability article content and strips nav/script boilerplate', async () => {
    const html = `<!doctype html><html><head><title>Ocean Currents | Science</title><script>var secret=1;</script></head>
      <body>
        <nav><a href="/">Home</a><a href="/about">About</a></nav>
        <article>
          <h1>AMOC Observations</h1>
          <p>Direct mooring arrays began measuring Atlantic overturning in 2004.</p>
          <p>Freshwater inflow affects deep water formation.</p>
        </article>
        <footer>Copyright 2026</footer>
      </body></html>`;

    const art = extractHtmlArticle(html);
    assert.equal(art.title, 'Ocean Currents | Science');
    assert.match(art.text, /# AMOC Observations/);
    assert.match(art.text, /2004/);
    assert.doesNotMatch(art.text, /Copyright 2026/);
    assert.doesNotMatch(art.text, /var secret=1/);

    const fetched = await fetchAndExtractWebPage('https://example.org/amoc', {
      fetchImpl: async () => new Response(html, { status: 200 }),
    });
    assert.equal(fetched.url, 'https://example.org/amoc');
    assert.match(fetched.text, /Atlantic overturning/);
  });

  it('normalizes WebVTT, SRT, and JSON audio transcripts', async () => {
    const vtt = `WEBVTT\n\n00:00:12.000 --> 00:00:16.000\nWelcome to the lab briefing.\n\n00:00:18.000 --> 00:00:22.000\nToday we review battery chemistry.`;
    const fromVtt = extractAudioTranscript(vtt);
    assert.match(fromVtt.text, /\[00:12\] Welcome to the lab briefing\./);

    const fromJson = await extractSource({
      kind: 'audio',
      title: 'Lab Sync',
      transcript: JSON.stringify([{ start: 65, speaker: 'Dr. Rao', text: 'Sodium-ion cells ship in Q3.' }]),
    });
    assert.equal(fromJson.title, 'Lab Sync');
    assert.match(fromJson.text, /\[01:05\] Dr\. Rao: Sodium-ion cells ship in Q3\./);
  });
});
