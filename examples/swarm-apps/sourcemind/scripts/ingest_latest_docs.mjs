// Ingest all Markdown guides from Latest_Docs/ into the SourceMind SQLite database
// under an "Analytic Server Knowledge Base" notebook (and a default guest/demo owner
// or specified email so the UI loads them immediately).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openDatabase } from '../src/db/database.mjs';
import { createAccounts } from '../src/auth/accounts.mjs';
import { createNotebookService } from '../src/notebooks/service.mjs';
import { createSourceService } from '../src/sources/service.mjs';

const DOCS_DIR = resolve(process.cwd(), 'Latest_Docs');
const DB_PATH = process.env.SOURCEMIND_DB_PATH || resolve(process.cwd(), 'data/sourcemind.sqlite');

async function main() {
  const db = openDatabase(DB_PATH);
  const accounts = createAccounts(db);
  const notebooks = createNotebookService(db);
  const sources = createSourceService(db);

  const email = process.env.SOURCEMIND_KB_EMAIL || 'kb@sourcemind.local';
  const password = process.env.SOURCEMIND_KB_PASSWORD || 'sourcemind123';

  let account = accounts.login(email, password);
  if (!account) {
    try {
      account = accounts.signup(email, password, 'Company Knowledge Bot');
    } catch {
      account = db.prepare('SELECT id, email, display_name AS displayName, role, is_guest AS isGuest FROM accounts WHERE email = ?').get(email);
    }
  }

  const existing = notebooks.listForOwner(account.id);
  let nb = existing.find((n) => n.title === 'Analytic Server Knowledge Base');
  if (!nb) {
    nb = notebooks.create({
      ownerId: account.id,
      title: 'Analytic Server Knowledge Base',
      description: 'Official documentation, XQL query reference, and Plasma/Workbench REST APIs from Latest_Docs.',
    });
  }

  // Enable read-only share link for easy instant access
  nb = notebooks.setSharing({ notebookId: nb.id, ownerId: account.id, enabled: true });

  const alreadyLoaded = new Set(sources.list(nb.id).map((s) => s.title));
  const files = readdirSync(DOCS_DIR)
    .filter((f) => f.endsWith('.md') && statSync(join(DOCS_DIR, f)).isFile())
    .sort();

  for (const file of files) {
    const title = file.replace(/\.md$/i, '');
    if (alreadyLoaded.has(title)) {
      console.log(`Skipping already-indexed: ${title}`);
      continue;
    }
    const content = readFileSync(join(DOCS_DIR, file), 'utf8');
    const started = Date.now();
    const added = await sources.add(nb.id, {
      kind: 'text',
      title,
      filename: file,
      content,
    });
    console.log(`Indexed ${title}: ${added.wordCount} words, ${added.chunkCount} chunks in ${Date.now() - started}ms`);
  }

  const totalChunks = db.prepare('SELECT COUNT(*) AS n FROM chunks WHERE notebook_id = ?').get(nb.id).n;
  console.log(`\nReady! Notebook ID=${nb.id}, ShareToken=${nb.shareToken}, TotalChunks=${totalChunks}`);
  console.log(`Login email=${email} password=${password}`);
  db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
