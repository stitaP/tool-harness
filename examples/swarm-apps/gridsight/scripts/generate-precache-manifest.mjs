// Regenerate public/precache-manifest.json from the files that ship in public/.
// Every public asset must be precached by the service worker (E8-G1 check).
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const PUBLIC_DIR = join(ROOT, 'public');

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const urls = new Set(['/', '/index.html']);
for (const file of walk(PUBLIC_DIR)) {
  const rel = relative(PUBLIC_DIR, file).split(sep).join('/');
  if (rel === 'precache-manifest.json') {
    urls.add('/precache-manifest.json');
    continue;
  }
  urls.add(`/${rel}`);
}

const manifest = [...urls].sort();
writeFileSync(join(PUBLIC_DIR, 'precache-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`wrote ${manifest.length} precache entries`);
