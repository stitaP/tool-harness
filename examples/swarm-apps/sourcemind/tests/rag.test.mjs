import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/database.mjs';
import { createAccounts } from '../src/auth/accounts.mjs';
import { createNotebookService } from '../src/notebooks/service.mjs';
import { chunkText } from '../src/rag/chunker.mjs';
import { createEmbedder, cosineSimilarity, encodeEmbedding, decodeEmbedding } from '../src/rag/embedder.mjs';
import { hybridSearch } from '../src/rag/search.mjs';
import { createSourceService } from '../src/sources/service.mjs';

describe('chunking, embeddings, and hybrid search', () => {
  it('chunks text with overlap and preserves headings and offsets', () => {
    const text = `# Grid Storage\n\n${'Lithium iron phosphate batteries provide stationary storage. '.repeat(12)}\n\n## Thermal Safety\n\nLFP cathodes resist thermal runaway up to 270 degrees Celsius.`;
    const chunks = chunkText(text, { chunkSize: 300, overlap: 60 });
    assert.ok(chunks.length >= 3);
    assert.equal(chunks[0].heading, 'Grid Storage');
    assert.equal(chunks[chunks.length - 1].heading, 'Thermal Safety');
    assert.ok(chunks[0].startOffset >= 0);
    assert.ok(chunks[0].endOffset > chunks[0].startOffset);
  });

  it('produces deterministic normalized vectors that rank similar texts higher', async () => {
    const embedder = createEmbedder({ provider: 'hashing' });
    const q = await embedder.embed('perovskite solar efficiency');
    const a = await embedder.embed('Tandem perovskite solar cells reached 29% efficiency.');
    const b = await embedder.embed('Sourdough bread fermentation requires wild yeast.');
    assert.ok(cosineSimilarity(q, a) > cosineSimilarity(q, b));

    const roundTrip = decodeEmbedding(encodeEmbedding(q));
    assert.equal(roundTrip.length, q.length);
    assert.ok(Math.abs(roundTrip[0] - q[0]) < 1e-6);
  });

  it('indexes sources, runs hybrid vector + BM25 search, and respects include/exclude toggles', async () => {
    const db = openDatabase(':memory:');
    const accounts = createAccounts(db);
    const user = accounts.signup('researcher@example.com', 'pass1234');
    const nb = createNotebookService(db).create({ ownerId: user.id, title: 'Energy' });
    const sources = createSourceService(db);

    const s1 = await sources.add(nb.id, {
      kind: 'text',
      title: 'Solar Report',
      content: '# Solar PV\n\nBifacial solar modules capture albedo reflections from the ground and boost yield by 9 percent.',
    });
    const s2 = await sources.add(nb.id, {
      kind: 'text',
      title: 'Hydro Report',
      content: '# Pumped Hydro\n\nClosed-loop pumped hydro storage balances multi-day wind lulls across mountain reservoirs.',
    });

    const solarHits = await hybridSearch(db, { notebookId: nb.id, query: 'bifacial albedo solar yield' });
    assert.ok(solarHits.length >= 1);
    assert.equal(solarHits[0].sourceId, s1.id);
    assert.ok(solarHits[0].bm25Score > 0);
    assert.ok(solarHits[0].vectorScore > 0);

    // Exclude s1 and verify it disappears from search results.
    sources.setIncluded(nb.id, s1.id, false);
    const afterExclude = await hybridSearch(db, { notebookId: nb.id, query: 'bifacial albedo solar yield' });
    assert.ok(afterExclude.every((h) => h.sourceId === s2.id));

    sources.remove(nb.id, s2.id);
    assert.equal(sources.list(nb.id).length, 1);
    db.close();
  });
});
