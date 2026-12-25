import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createSourceMindServer } from '../server.mjs';
import { createStoredZip } from '../src/extractors/zip.mjs';

function makeFlatePdf(textLine) {
  const contentStream = `BT /F1 12 Tf 72 720 Td (${textLine}) Tj ET`;
  const compressed = deflateSync(Buffer.from(contentStream, 'latin1'));
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1'),
    Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n', 'latin1'),
    Buffer.from('3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj\n', 'latin1'),
    Buffer.from(`4 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
    compressed,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
  ]);
}

function makeDocx(heading, paragraph) {
  return createStoredZip([
    {
      name: 'word/document.xml',
      data: `<?xml version="1.0"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${heading}</w:t></w:r></w:p>
            <w:p><w:r><w:t>${paragraph}</w:t></w:r></w:p>
          </w:body>
        </w:document>`,
    },
  ]);
}

describe('SourceMind HTTP e2e workflow', () => {
  it('adds three sources, answers grounded questions with exact citations, generates study guide & timeline, builds audio overview MP3, and shares read-only', async () => {
    const workDir = mkdtempSync(join(tmpdir(), 'sourcemind-e2e-'));
    const dbPath = join(workDir, 'test.sqlite');
    const mediaDir = join(workDir, 'audio');

    const fakeFetch = async (url) => {
      if (String(url).includes('ocean-thermal.example')) {
        return new Response(
          `<!doctype html><html><head><title>Ocean Thermal Report</title></head><body>
            <nav>Menu</nav>
            <article>
              <h1>OTEC Pilot Milestones</h1>
              <p>In March 2021, the Okinawa OTEC pilot plant delivered 100 kilowatts of continuous power.</p>
              <p>Deep seawater intake pipes draw 4 degree Celsius water from 700 meters depth.</p>
            </article>
          </body></html>`,
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const server = createSourceMindServer({
      dbPath,
      mediaDir,
      ttsProvider: 'synth',
      fetchImpl: fakeFetch,
      log: () => {},
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    let cookie = '';

    async function req(path, opts = {}) {
      const headers = { ...(opts.headers || {}) };
      if (cookie) headers.cookie = cookie;
      let body = opts.body;
      if (body && !(body instanceof FormData) && typeof body === 'object') {
        headers['content-type'] = 'application/json';
        body = JSON.stringify(body);
      }
      const res = await fetch(`${baseUrl}${path}`, { ...opts, headers, body });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) {
        cookie = setCookie.split(';')[0];
      }
      const data = res.headers.get('content-type')?.includes('application/json') ? await res.json() : await res.text();
      return { res, data };
    }

    try {
      // 1. PWA & health check
      const health = await req('/healthz');
      assert.equal(health.res.status, 200);
      assert.equal(health.data.ok, true);

      const manifestRes = await fetch(`${baseUrl}/manifest.json`);
      assert.equal(manifestRes.status, 200);
      const manifest = await manifestRes.json();
      assert.equal(manifest.name, 'SourceMind');

      // 2. Signup & create notebook
      const signup = await req('/api/auth/signup', {
        method: 'POST',
        body: { email: 'lead@sourcemind.test', password: 'password123', displayName: 'Lead Researcher' },
      });
      assert.equal(signup.res.status, 201);
      assert.ok(cookie.includes('sourcemind_session='));

      const nbRes = await req('/api/notebooks', {
        method: 'POST',
        body: { title: 'Clean Energy Synthesis', description: 'Three-source e2e test' },
      });
      assert.equal(nbRes.res.status, 201);
      const nbId = nbRes.data.notebook.id;

      // 3. Add Source 1: PDF upload via multipart/form-data
      const pdfForm = new FormData();
      pdfForm.append('title', 'Geothermal Wells PDF');
      pdfForm.append('file', new Blob([makeFlatePdf('Enhanced geothermal systems drilled 3500 meters in 2019 and reached 220 degrees Celsius.')], { type: 'application/pdf' }), 'geothermal.pdf');
      const s1Res = await req(`/api/notebooks/${nbId}/sources`, { method: 'POST', body: pdfForm });
      assert.equal(s1Res.res.status, 201);
      const s1 = s1Res.data.source;
      assert.equal(s1.kind, 'pdf');

      // 4. Add Source 2: Web page extraction
      const s2Res = await req(`/api/notebooks/${nbId}/sources`, {
        method: 'POST',
        body: { kind: 'web', url: 'https://ocean-thermal.example/report' },
      });
      assert.equal(s2Res.res.status, 201);
      const s2 = s2Res.data.source;
      assert.equal(s2.kind, 'web');
      assert.equal(s2.title, 'Ocean Thermal Report');

      // 5. Add Source 3: DOCX upload
      const docxForm = new FormData();
      docxForm.append('title', 'Tidal Turbines Brief');
      docxForm.append(
        'file',
        new Blob([makeDocx('Tidal Array Deployment', 'By September 2024, four submerged tidal turbines generated 6 megawatts in the Pentland Firth.')], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
        'tidal.docx',
      );
      const s3Res = await req(`/api/notebooks/${nbId}/sources`, { method: 'POST', body: docxForm });
      assert.equal(s3Res.res.status, 201);
      const s3 = s3Res.data.source;
      assert.equal(s3.kind, 'docx');

      // 6. Ask grounded question & verify citation points to the exact passage
      const chatRes = await req(`/api/notebooks/${nbId}/chat`, {
        method: 'POST',
        body: { question: 'How deep are the deep seawater intake pipes in the OTEC pilot?' },
      });
      assert.equal(chatRes.res.status, 201);
      const ans = chatRes.data.assistantMessage;
      assert.equal(ans.grounded, true);
      assert.match(ans.content, /700 meters/i);
      assert.match(ans.content, /\[1\]/);
      assert.equal(ans.citations[0].sourceId, s2.id);
      assert.match(ans.citations[0].text, /700 meters/);

      // 7. Toggle s2 excluded, verify it's not cited, then restore
      await req(`/api/notebooks/${nbId}/sources/${s2.id}`, { method: 'PATCH', body: { included: false } });
      const excludedChat = await req(`/api/notebooks/${nbId}/chat`, {
        method: 'POST',
        body: { question: 'How deep are the deep seawater intake pipes in the OTEC pilot?' },
      });
      assert.ok(excludedChat.data.assistantMessage.citations.every((c) => c.sourceId !== s2.id));
      await req(`/api/notebooks/${nbId}/sources/${s2.id}`, { method: 'PATCH', body: { included: true } });

      // 8. Generate Study Guide, Timeline, and Mind Map
      const guideRes = await req(`/api/notebooks/${nbId}/notes/generate`, {
        method: 'POST',
        body: { kind: 'study_guide' },
      });
      assert.equal(guideRes.res.status, 201);
      assert.match(guideRes.data.note.contentMarkdown, /Review Questions/);

      const timelineRes = await req(`/api/notebooks/${nbId}/notes/generate`, {
        method: 'POST',
        body: { kind: 'timeline' },
      });
      assert.equal(timelineRes.res.status, 201);
      const events = timelineRes.data.note.data.events;
      assert.ok(events.length >= 3);
      assert.equal(events[0].dateLabel, '2019');
      assert.ok(events.some((e) => e.dateLabel === 'March 2021'));
      assert.ok(events.some((e) => e.dateLabel === 'September 2024'));

      const mapRes = await req(`/api/notebooks/${nbId}/notes/generate`, {
        method: 'POST',
        body: { kind: 'mind_map' },
      });
      assert.equal(mapRes.res.status, 201);
      assert.equal(mapRes.data.note.data.root.children.length, 3);

      // 9. Generate Audio Overview MP3 file and stream it with Range support
      const audioRes = await req(`/api/notebooks/${nbId}/audio`, { method: 'POST', body: {} });
      assert.equal(audioRes.res.status, 201);
      const overview = audioRes.data.audioOverview;
      assert.equal(existsSync(overview.audioPath), true);
      assert.ok(overview.chapters.length >= 5);
      const mp3Bytes = readFileSync(overview.audioPath);
      assert.equal(mp3Bytes.subarray(0, 3).toString('ascii'), 'ID3');

      const streamRes = await fetch(`${baseUrl}${overview.audioUrl}`, {
        headers: { cookie, range: 'bytes=0-127' },
      });
      assert.equal(streamRes.status, 206);
      assert.equal((await streamRes.arrayBuffer()).byteLength, 128);

      // 10. Read-only share link works unauthenticated
      const shareRes = await req(`/api/notebooks/${nbId}/share`, {
        method: 'POST',
        body: { enabled: true },
      });
      assert.equal(shareRes.res.status, 200);
      const shareToken = shareRes.data.notebook.shareToken;
      assert.ok(shareToken);

      const publicView = await fetch(`${baseUrl}/api/shared/${shareToken}`);
      assert.equal(publicView.status, 200);
      const publicData = await publicView.json();
      assert.equal(publicData.readOnly, true);
      assert.equal(publicData.sources.length, 3);
      assert.equal(publicData.audioOverviews.length, 1);

      const publicAudio = await fetch(`${baseUrl}${overview.audioUrl}?share=${shareToken}`);
      assert.equal(publicAudio.status, 200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      rmSync(workDir, { recursive: true, force: true });
    }
  });
});
