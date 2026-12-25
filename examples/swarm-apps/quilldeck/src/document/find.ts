import { Paragraph, Run } from './model.ts';

export interface FindOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

export interface FindMatch {
  blockIndex: number;
  start: number;
  end: number;
  text: string;
}

export type ReplaceScope =
  | 'all'
  | 'current'
  | {
      blockIndex?: number;
      start?: number;
    };

type TextBlock = Paragraph | { runs: Run[] };

function blocksOf(model: TextBlock[] | { blocks: TextBlock[] }): TextBlock[] {
  return Array.isArray(model) ? model : model.blocks;
}

/** Find non-overlapping matches in document block text. */
export function find(
  model: TextBlock[] | { blocks: TextBlock[] },
  query: string,
  options: FindOptions = {},
): FindMatch[] {
  if (!query) return [];
  const needle = options.caseSensitive ? query : query.toLocaleLowerCase();
  const matches: FindMatch[] = [];
  blocksOf(model).forEach((block, blockIndex) => {
    const text = block.runs.map((run) => run.text).join('');
    const haystack = options.caseSensitive ? text : text.toLocaleLowerCase();
    let start = 0;
    while (start <= haystack.length - needle.length) {
      const index = haystack.indexOf(needle, start);
      if (index < 0) break;
      const end = index + needle.length;
      const wordBefore = index === 0 || !/[\p{L}\p{N}_]/u.test(text[index - 1]);
      const wordAfter =
        end === text.length || !/[\p{L}\p{N}_]/u.test(text[end]);
      if (!options.wholeWord || (wordBefore && wordAfter)) {
        matches.push({
          blockIndex,
          start: index,
          end,
          text: text.slice(index, end),
        });
      }
      start = index + needle.length;
    }
  });
  return matches;
}

/** Replace one text range while retaining the formatting of surrounding runs. */
function replaceRange(
  block: TextBlock,
  start: number,
  end: number,
  replacement: string,
): void {
  const result: Run[] = [];
  let offset = 0;
  let inserted = false;
  for (const run of block.runs) {
    const runEnd = offset + run.text.length;
    if (runEnd <= start || offset >= end) {
      result.push(run);
    } else {
      const before = run.text.slice(0, Math.max(0, start - offset));
      const after = run.text.slice(Math.min(run.text.length, end - offset));
      if (before) result.push(new Run(before, run.formatting));
      if (!inserted) {
        result.push(new Run(replacement, run.formatting));
        inserted = true;
      }
      if (after) result.push(new Run(after, run.formatting));
    }
    offset = runEnd;
  }
  if (!inserted && start === end) result.push(new Run(replacement));
  block.runs = result;
}

/** Replace matches in the model. Scope defaults to all; current needs a position. */
export function replace(
  model: TextBlock[] | { blocks: TextBlock[] },
  query: string,
  replacement: string,
  scope: ReplaceScope = 'all',
  options: FindOptions = {},
): number {
  const blocks = blocksOf(model);
  let matches = find(blocks, query, options);
  if (scope === 'current') matches = matches.slice(0, 1);
  else if (typeof scope === 'object') {
    matches = matches.filter(
      (match) =>
        (scope.blockIndex === undefined ||
          match.blockIndex === scope.blockIndex) &&
        (scope.start === undefined || match.start === scope.start),
    );
    if (scope.start !== undefined) matches = matches.slice(0, 1);
  }
  for (const match of [...matches].reverse()) {
    replaceRange(blocks[match.blockIndex], match.start, match.end, replacement);
  }
  return matches.length;
}

export function clearHighlights(surface: any): void {
  for (const mark of Array.from(
    surface.querySelectorAll('mark[data-find-match]'),
  )) {
    mark.replaceWith(...Array.from(mark.childNodes));
  }
  surface.normalize();
}

/** Highlight model matches in the corresponding rendered block DOM. */
export function highlightMatches(surface: any, matches: FindMatch[]): void {
  clearHighlights(surface);
  const doc = surface.ownerDocument;
  const ordered = [...matches].sort(
    (a, b) => b.blockIndex - a.blockIndex || b.start - a.start,
  );
  for (const match of ordered) {
    const block = surface.children[match.blockIndex];
    if (!block) continue;
    const walker = doc.createTreeWalker(block, 4);
    let offset = 0;
    let node = walker.nextNode();
    while (node) {
      const next = walker.nextNode();
      const end = offset + node.nodeValue.length;
      if (end > match.start && offset < match.end && node.nodeValue) {
        const range = doc.createRange();
        range.setStart(node, Math.max(0, match.start - offset));
        range.setEnd(node, Math.min(node.nodeValue.length, match.end - offset));
        const mark = doc.createElement('mark');
        mark.dataset.findMatch = 'true';
        range.surroundContents(mark);
      }
      offset = end;
      node = next;
    }
  }
}

/** Create the custom find/replace dialog used by the editor. */
export function createFindDialog(doc: any): any {
  let dialog = doc.getElementById('find-dialog');
  if (dialog) return dialog;
  dialog = doc.createElement('dialog');
  dialog.id = 'find-dialog';
  dialog.setAttribute('aria-label', 'Find and replace');
  const findInput = doc.createElement('input');
  findInput.id = 'find-query';
  findInput.type = 'search';
  findInput.placeholder = 'Find';
  findInput.setAttribute('aria-label', 'Find');
  const replaceInput = doc.createElement('input');
  replaceInput.id = 'find-replacement';
  replaceInput.type = 'text';
  replaceInput.placeholder = 'Replace';
  replaceInput.setAttribute('aria-label', 'Replace');
  const replaceButton = doc.createElement('button');
  replaceButton.id = 'find-replace-all';
  replaceButton.type = 'button';
  replaceButton.textContent = 'Replace all';
  const closeButton = doc.createElement('button');
  closeButton.id = 'find-close';
  closeButton.type = 'button';
  closeButton.textContent = 'Close';
  closeButton.addEventListener('click', () => dialog.close());
  dialog.append(findInput, replaceInput, replaceButton, closeButton);
  doc.body.appendChild(dialog);
  return dialog;
}

export function openFindDialog(doc: any): any {
  const dialog = createFindDialog(doc);
  if (!dialog.open) {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }
  dialog.querySelector('#find-query').focus();
  return dialog;
}

/** Override Ctrl/Cmd+F without interfering with other browser shortcuts. */
export function attachFindKeyboard(target: any, doc: any): () => void {
  const listener = (event: any) => {
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      event.key.toLowerCase() === 'f'
    ) {
      event.preventDefault();
      openFindDialog(doc);
    }
  };
  target.addEventListener('keydown', listener);
  return () => target.removeEventListener('keydown', listener);
}
