/**
 * Client-side spell checker for QuillDeck documents.
 * Loads a bundled word list (public/assets/dictionary.txt) and offers
 * check(word) plus edit-distance based suggest(word, max).
 */

/** Default location of the bundled word list, relative to the app root. */
export const DEFAULT_DICTIONARY_URL = '/assets/dictionary.txt';

/** Maximum edit distance considered when generating suggestions. */
export const MAX_EDIT_DISTANCE = 2;

/** Normalize a raw token into a lowercase dictionary word (or ''). */
export function normalizeWord(raw: string): string {
  return (raw ?? '').toLowerCase().replace(/[^a-zà-öø-ÿ'’-]/g, '');
}

/** Classic Levenshtein edit distance between two strings. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

/** SpellChecker backed by a bundled word list. */
export class SpellChecker {
  words: Set<string>;
  loaded: boolean;
  private url: string;
  private fetchImpl: typeof fetch | undefined;

  constructor(options: { url?: string; fetchImpl?: typeof fetch } = {}) {
    this.words = new Set<string>();
    this.loaded = false;
    this.url = options.url ?? DEFAULT_DICTIONARY_URL;
    this.fetchImpl = options.fetchImpl;
  }

  /** Load the word list over HTTP. Resolves once the dictionary is ready. */
  async load(url?: string, fetchImpl?: typeof fetch): Promise<SpellChecker> {
    const target = url ?? this.url;
    const doFetch = fetchImpl ?? this.fetchImpl ?? globalThis.fetch?.bind(globalThis);
    if (!doFetch) throw new Error('SpellChecker.load requires fetch');
    const started = Date.now();
    const response = await doFetch(target);
    if (!response.ok) throw new Error(`Failed to load dictionary: ${response.status}`);
    const text = await response.text();
    this.loadText(text);
    this.loaded = true;
    this.loadDurationMs = Date.now() - started;
    return this;
  }

  loadDurationMs: number | null = null;

  /** Load words directly from text (one word per line). */
  loadText(text: string): SpellChecker {
    this.words = new Set<string>();
    for (const line of text.split(/\r?\n/)) {
      const word = normalizeWord(line);
      if (word) this.words.add(word);
    }
    this.loaded = true;
    return this;
  }

  /** True when the word is in the dictionary (case-insensitive). */
  check(word: string): boolean {
    const normalized = normalizeWord(word);
    if (!normalized) return true; // punctuation-only tokens are not misspelled
    return this.words.has(normalized);
  }

  /**
   * Return up to `max` suggestions for a misspelled word, ranked by
   * edit distance then alphabetically.
   */
  suggest(word: string, max: number = 5): string[] {
    const normalized = normalizeWord(word);
    if (!normalized || this.words.has(normalized)) return [];
    const scored: Array<{ word: string; distance: number }> = [];
    for (const candidate of this.words) {
      // Cheap length filter: edit distance is at least the length difference.
      if (Math.abs(candidate.length - normalized.length) > MAX_EDIT_DISTANCE) continue;
      const distance = levenshtein(normalized, candidate);
      if (distance <= MAX_EDIT_DISTANCE) scored.push({ word: candidate, distance });
    }
    scored.sort((a, b) => a.distance - b.distance || (a.word < b.word ? -1 : 1));
    return scored.slice(0, Math.max(0, max)).map((s) => s.word);
  }
}

export default SpellChecker;
