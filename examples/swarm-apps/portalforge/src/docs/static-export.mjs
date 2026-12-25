// US0287: Export docs, generated API references and suite media as a static site.

import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from './markdown.mjs';
import { renderPage, escapeHtml, normalizeBaseUrl } from './template.mjs';
import { renderReference } from '../portal/reference/index.mjs';
import { DEFAULT_MEDIA_ROOT } from '../media/library.mjs';

const STATIC_SEARCH_SOURCE = fileURLToPath(new URL('../../public/js/static-search.mjs', import.meta.url));

function safeRelativePath(value) {
  const path = String(value ?? '').replaceAll('\\', '/').replace(/^\/+/, '');
  if (!path || path.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`Invalid export path: ${value}`);
  }
  return path;
}

function htmlPath(path) {
  const safePath = safeRelativePath(path);
  return /\.html?$/i.test(safePath)
    ? safePath
    : safePath.replace(/\.(?:md|markdown)$/i, '') + '.html';
}

function mediaKind(item) {
  if (item.kind === 'img' || item.kind === 'vid') return item.kind;
  if (item.type === 'video') return 'vid';
  return 'img';
}

function mediaOutputPath(item) {
  const kind = mediaKind(item);
  const extension = extname(String(item.path ?? item.url ?? ''));
  return safeRelativePath(`media/${kind}/${item.id}${extension}`);
}

function normalizeMedia(item, baseUrl) {
  const kind = mediaKind(item);
  return {
    ...item,
    kind,
    url: `${baseUrl}${mediaOutputPath(item)}`,
  };
}

function readDatabase(db) {
  if (!db) return { pages: [], apiReferences: [], media: [] };
  const pages = db.prepare('SELECT path, version, title, content FROM docs ORDER BY path, version').all();
  const media = db.prepare(
    "SELECT id, type, path, title FROM media_library WHERE deleted_at IS NULL AND type IN ('image', 'video') ORDER BY id",
  ).all();
  let apiReferences = [];
  const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'api_versions'").get();
  if (table) {
    const columns = db.prepare('PRAGMA table_info(api_versions)').all().map((column) => column.name);
    if (columns.includes('model_json')) {
      apiReferences = db.prepare(`
        SELECT c.id, c.name, v.version, v.model_json
        FROM api_catalog c JOIN api_versions v ON v.id = c.current_version_id
        ORDER BY c.id
      `).all().map((row) => ({
        path: `api/${row.id}.html`,
        title: row.name,
        version: String(row.version),
        model: JSON.parse(row.model_json),
      }));
    }
  }
  return { pages, apiReferences, media };
}

function sidebarHtml(entries, baseUrl) {
  return entries.map((entry) =>
    `<a class="docs-page" data-path="${escapeHtml(entry.path)}" href="${escapeHtml(baseUrl + entry.outputPath)}">${escapeHtml(entry.title)}</a>`,
  ).join('\n');
}

async function copyMedia(provider, item, destination) {
  if (!provider) throw new Error('exportAll needs a mediaProvider to copy media');
  if (typeof provider.copy === 'function') return provider.copy(item, destination);
  if (typeof provider.copyFile === 'function') return provider.copyFile(item.path, destination);
  throw new Error('mediaProvider must implement copy(media, destination) or copyFile(source, destination)');
}

/** Filesystem adapter; other storage backends can implement the same copy method. */
export function createFilesystemMediaProvider({ mediaRoot = DEFAULT_MEDIA_ROOT } = {}) {
  const root = resolve(mediaRoot);
  return {
    async copy(item, destination) {
      const source = resolve(root, String(item.path ?? ''));
      if (source !== root && !source.startsWith(root + sep)) throw new Error('Media path escapes mediaRoot');
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(source, destination);
    },
  };
}

/**
 * Export all supplied (or SQLite-backed) public content.
 * @returns {Promise<{outDir:string, pages:number, media:number, files:string[]}>}
 */
export async function exportAll({
  outDir,
  baseUrl = '/',
  mediaProvider,
  db,
  pages,
  apiReferences,
  media,
} = {}) {
  if (!outDir) throw new Error('exportAll needs outDir');
  const outputRoot = resolve(outDir);
  const base = normalizeBaseUrl(baseUrl);
  const stored = readDatabase(db);
  const docPages = pages ?? stored.pages;
  const references = apiReferences ?? stored.apiReferences;
  const mediaItems = (media ?? stored.media).map((item) => normalizeMedia(item, base));
  const versions = [...new Set(docPages.map((page) => String(page.version ?? 'latest')))];
  const entries = [];
  const searchIndex = [];
  const files = [];

  function write(relativePath, content) {
    const safePath = safeRelativePath(relativePath);
    const destination = join(outputRoot, safePath);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content);
    files.push(safePath);
  }

  for (const page of docPages) {
    const outputPath = htmlPath(page.path);
    const parsed = parse(String(page.content ?? ''), { mediaLibrary: mediaItems });
    const entry = {
      path: String(page.path),
      outputPath,
      title: String(page.title || parsed.frontMatter.title || page.path),
      version: String(page.version ?? 'latest'),
      html: parsed.html,
      content: String(page.content ?? ''),
      tryItEnabled: false,
    };
    entries.push(entry);
    searchIndex.push({ path: outputPath, version: entry.version, title: entry.title, content: entry.content });
  }

  for (const reference of references) {
    const outputPath = htmlPath(reference.path ?? `api/${reference.id}.html`);
    const model = reference.model ?? reference.apiModel;
    const html = reference.html ?? renderReference(model);
    const title = String(reference.title ?? model?.info?.title ?? 'API Reference');
    const version = String(reference.version ?? model?.info?.version ?? 'latest');
    const content = String(reference.content ?? model?.info?.description ?? title);
    entries.push({ path: outputPath, outputPath, title, version, html, content, tryItEnabled: false });
    searchIndex.push({ path: outputPath, version, title, content });
  }

  for (const entry of entries) {
    write(entry.outputPath, renderPage({
      title: entry.title,
      html: entry.html,
      sidebarHtml: sidebarHtml(entries, base),
      version: entry.version,
      versions,
      baseUrl: base,
      tryItEnabled: false,
    }));
  }

  for (const item of mediaItems) {
    const outputPath = mediaOutputPath(item);
    const destination = join(outputRoot, outputPath);
    mkdirSync(dirname(destination), { recursive: true });
    await copyMedia(mediaProvider, item, destination);
    files.push(outputPath);
  }

  const links = entries.map((entry) =>
    `<li><a href="${escapeHtml(base + entry.outputPath)}">${escapeHtml(entry.title)}</a></li>`,
  ).join('');
  write('index.html', renderPage({
    title: 'Documentation',
    html: `<h1>Documentation</h1><ul>${links}</ul>`,
    sidebarHtml: sidebarHtml(entries, base),
    version: versions.at(-1) ?? 'latest',
    versions,
    baseUrl: base,
  }));
  write('404.html', renderPage({
    title: 'Page not found',
    html: '<h1>Page not found</h1><p><a href="index.html">Return to documentation</a></p>',
    sidebarHtml: sidebarHtml(entries, base),
    versions,
    baseUrl: base,
  }));
  write('search-index.json', `${JSON.stringify(searchIndex, null, 2)}\n`);
  mkdirSync(join(outputRoot, 'js'), { recursive: true });
  copyFileSync(STATIC_SEARCH_SOURCE, join(outputRoot, 'js/static-search.mjs'));
  files.push('js/static-search.mjs');
  return { outDir: outputRoot, pages: entries.length, media: mediaItems.length, files: files.sort() };
}

export default exportAll;
