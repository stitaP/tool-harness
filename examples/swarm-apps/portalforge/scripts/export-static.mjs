#!/usr/bin/env node
// US0287: node scripts/export-static.mjs --out dist --base-url /

import { openDatabase } from '../src/db/database.mjs';
import { exportAll, createFilesystemMediaProvider } from '../src/docs/static-export.mjs';
import { DEFAULT_MEDIA_ROOT } from '../src/media/library.mjs';

export function parseArgs(argv) {
  const options = { outDir: 'dist', baseUrl: '/', mediaRoot: DEFAULT_MEDIA_ROOT };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const key = { '--out': 'outDir', '--base-url': 'baseUrl', '--media-root': 'mediaRoot', '--db': 'dbPath' }[argument];
    if (!key || !argv[index + 1]) throw new Error(`Unknown or incomplete argument: ${argument}`);
    options[key] = argv[++index];
  }
  return options;
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const db = openDatabase(options.dbPath);
  try {
    const result = await exportAll({
      outDir: options.outDir,
      baseUrl: options.baseUrl,
      db,
      mediaProvider: createFilesystemMediaProvider({ mediaRoot: options.mediaRoot }),
    });
    console.log(`Exported ${result.pages} pages and ${result.media} media files to ${result.outDir}`);
    return result;
  } finally {
    db.close();
  }
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  main().catch((error) => {
    console.error(`Static export failed: ${error.message}`);
    process.exitCode = 1;
  });
}
