// US0283: AST-level resolution of `media:` references (Img images / Vid videos).
//
// A documentation page references suite media with Markdown links such as
//   ![Blue arrow](media:img:abc123)
//   ![Video](media:vid:xyz789)
// The Markdown parser (src/docs/markdown.mjs) turns those into `image` AST nodes;
// this module rewrites them into `media` nodes that carry the real URL, so the
// server-side render and the (later) static export both point at the current
// media file instead of a stale hard-coded path.
//
// The resolver is deliberately AST-level and dependency-free: it is shared by
// the server-side render (src/docs/markdown.mjs) and by the static export.

/** Matches a media reference URL: `media:img:<id>` or `media:vid:<id>`. */
export const MEDIA_REF_RE = /^media:(img|vid):([A-Za-z0-9._-]+)$/;

/** Media kinds understood by the picker and the resolver. */
export const MEDIA_KINDS = ['img', 'vid'];

/**
 * Parse a media reference URL.
 * @param {string} url
 * @returns {{kind:'img'|'vid', id:string}|null}
 */
export function parseMediaRef(url) {
  const match = MEDIA_REF_RE.exec(String(url ?? '').trim());
  if (!match) return null;
  return { kind: match[1], id: match[2] };
}

/**
 * The canonical URL of a media asset when the library has no explicit URL.
 * @param {'img'|'vid'} kind
 * @param {string} id
 * @returns {string}
 */
export function defaultMediaUrl(kind, id) {
  return `/media/${kind}/${id}`;
}

/**
 * Build the Markdown reference inserted by the media picker.
 * @param {'img'|'vid'} kind
 * @param {string} id
 * @param {string} [alt]
 * @returns {string} e.g. `![Image](media:img:abc123)`
 */
export function mediaRefMarkdown(kind, id, alt) {
  const label = alt ?? (kind === 'vid' ? 'Video' : 'Image');
  return `![${label}](media:${kind}:${id})`;
}

/**
 * Index a media library by id (and by `kind:id` when the item declares a kind).
 * @param {Array<{id:string, url?:string, kind?:string, type?:string}>|{media?:Array}} mediaLibrary
 * @returns {Map<string, object>}
 */
export function buildMediaIndex(mediaLibrary) {
  const index = new Map();
  const items = Array.isArray(mediaLibrary)
    ? mediaLibrary
    : (mediaLibrary?.media ?? mediaLibrary?.items ?? []);
  for (const item of items) {
    if (!item || !item.id) continue;
    index.set(String(item.id), item);
    const kind = item.kind ?? item.mediaType ?? item.type;
    if (kind) index.set(`${kind}:${item.id}`, item);
  }
  return index;
}

/**
 * Resolve every `media:` reference in an AST into a `media` node with a real URL.
 * The input AST is not mutated; a resolved copy is returned.
 *
 * @param {object|Array} ast
 * @param {Array<{id:string, url?:string}>} mediaLibrary
 * @returns {object|Array} the resolved AST
 */
export function resolveMediaRefs(ast, mediaLibrary) {
  const index = buildMediaIndex(mediaLibrary);
  return mapAst(ast, index);
}

function mapAst(node, index) {
  if (Array.isArray(node)) return node.map((child) => mapAst(child, index));
  if (!node || typeof node !== 'object') return node;

  const resolved = resolveNode(node, index);
  if (resolved !== node) return resolved;

  const clone = { ...node };
  if (Array.isArray(node.children)) {
    clone.children = node.children.map((child) => mapAst(child, index));
  }
  if (Array.isArray(node.tabs)) {
    clone.tabs = node.tabs.map((tab) => mapAst(tab, index));
  }
  return clone;
}

function resolveNode(node, index) {
  if (node.type === 'image' || node.type === 'link') {
    const ref = parseMediaRef(node.url);
    if (!ref) return node;
    const item = index.get(`${ref.kind}:${ref.id}`) ?? index.get(ref.id);
    const url = item?.url || defaultMediaUrl(ref.kind, ref.id);
    const alt = node.type === 'image' ? (node.alt ?? '') : plainText(node.children);
    return { type: 'media', mediaType: ref.kind, id: ref.id, url, alt };
  }
  if (node.type === 'media') {
    const item = index.get(`${node.mediaType}:${node.id}`) ?? index.get(node.id);
    const url = item?.url || node.url || defaultMediaUrl(node.mediaType, node.id);
    return { ...node, url };
  }
  if (node.type === 'guideStep' && Array.isArray(node.media)) {
    const resolvedMedia = node.media.map((m) => {
      const ref = parseMediaRef(m.url);
      if (!ref) return m;
      const item = index.get(`${ref.kind}:${ref.id}`) ?? index.get(ref.id);
      const url = item?.url || defaultMediaUrl(ref.kind, ref.id);
      return { ...m, url };
    });
    return { ...node, media: resolvedMedia };
  }
  return node;
}

function plainText(children) {
  if (!Array.isArray(children)) return '';
  return children
    .map((child) => {
      if (!child || typeof child !== 'object') return '';
      if (child.type === 'text') return child.content ?? '';
      if (Array.isArray(child.children)) return plainText(child.children);
      return '';
    })
    .join('');
}

/**
 * Collect every media reference used in an AST (used for "Used in" tracking).
 * @param {object|Array} ast
 * @returns {Array<{kind:'img'|'vid', id:string}>}
 */
export function collectMediaRefs(ast) {
  const found = [];
  const seen = new Set();
  walk(ast, (node) => {
    if (!node || typeof node !== 'object') return;
    const url = node.type === 'media'
      ? `media:${node.mediaType}:${node.id}`
      : (node.type === 'image' || node.type === 'link' ? node.url : null);
    const ref = parseMediaRef(url);
    if (!ref) return;
    const key = `${ref.kind}:${ref.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push(ref);
  });
  return found;
}

function walk(node, visit) {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (!node || typeof node !== 'object') return;
  visit(node);
  if (Array.isArray(node.children)) walk(node.children, visit);
  if (Array.isArray(node.tabs)) walk(node.tabs, visit);
}

export default resolveMediaRefs;