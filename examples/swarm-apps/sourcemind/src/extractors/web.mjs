// Readability-style HTML article extractor and URL fetcher behind an adapter.

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

export function decodeHtmlEntities(text) {
  return String(text ?? '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES[name] ?? full);
}

function stripTags(html) {
  return decodeHtmlEntities(String(html ?? '').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

function removeBoilerplate(html) {
  return String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|template|iframe|nav|footer|aside|form)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(div|section|header)\b[^>]*(?:class|id)=["'][^"']*(?:sidebar|footer|navbar|nav-menu|cookie|banner|advert|promo)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi, '');
}

function pickMainContent(cleanedHtml) {
  const articleMatch = cleanedHtml.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  if (articleMatch && stripTags(articleMatch[1]).length > 120) {
    return articleMatch[1];
  }
  const mainMatch = cleanedHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (mainMatch && stripTags(mainMatch[1]).length > 120) {
    return mainMatch[1];
  }
  const bodyMatch = cleanedHtml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  return bodyMatch ? bodyMatch[1] : cleanedHtml;
}

/**
 * Extract readable title + structured markdown-like text from HTML.
 * @param {string} html
 * @param {string} [url]
 * @returns {{ title: string, text: string }}
 */
export function extractHtmlArticle(html, url = '') {
  const raw = String(html ?? '');
  const titleTag = raw.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const ogTitle = raw.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1];
  const h1Title = raw.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const title = stripTags(ogTitle || titleTag || h1Title || '') || url || 'Web Article';

  const cleaned = removeBoilerplate(raw);
  const main = pickMainContent(cleaned);

  // Convert structural HTML elements into readable paragraphs & markdown headings.
  const structured = main
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
      const heading = stripTags(inner);
      return heading ? `\n\n${'#'.repeat(Number(lvl))} ${heading}\n\n` : '\n';
    })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => {
      const item = stripTags(inner);
      return item ? `\n- ${item}` : '';
    })
    .replace(/<(p|blockquote|pre|tr|div|section)\b[^>]*>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n');

  const text = decodeHtmlEntities(structured.replace(/<[^>]+>/g, ' '))
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title, text };
}

/**
 * Fetch and extract a web page via an injectable fetch implementation.
 * @param {string} url
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ title: string, url: string, text: string }>}
 */
export async function fetchAndExtractWebPage(url, { fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  let parsed;
  try {
    parsed = new URL(String(url ?? '').trim());
  } catch {
    throw new Error('Invalid web URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported');
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch implementation is required');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(parsed.toString(), {
      headers: { 'user-agent': 'SourceMind/1.0 (+research-notebook)' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch web page (HTTP ${res.status})`);
    }
    const html = await res.text();
    const { title, text } = extractHtmlArticle(html, parsed.toString());
    return { title, url: parsed.toString(), text };
  } finally {
    clearTimeout(timer);
  }
}

export default { extractHtmlArticle, fetchAndExtractWebPage, decodeHtmlEntities };
