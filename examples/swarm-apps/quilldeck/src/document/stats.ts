export interface StatsBlock {
  runs?: Array<{ text: string }>;
  text?: string;
}

export type StatsModel = StatsBlock[] | { blocks: StatsBlock[] } | string;

function blocksOf(model: StatsModel): StatsBlock[] {
  if (typeof model === 'string') return [{ text: model }];
  return Array.isArray(model) ? model : model.blocks;
}

function blockText(block: StatsBlock): string {
  if (Array.isArray(block.runs)) return block.runs.map((run) => run.text).join('');
  return block.text ?? '';
}

export function documentText(model: StatsModel): string {
  return blocksOf(model).map(blockText).join('\n');
}

/** Count Unicode words/numbers separated by whitespace. */
export function wordCount(model: StatsModel): number {
  const text = documentText(model).trim();
  return text ? text.split(/\s+/u).length : 0;
}

/** Count characters, excluding the separators inserted between blocks. */
export function charCount(model: StatsModel): number {
  return blocksOf(model).reduce((total, block) => total + blockText(block).length, 0);
}

export function paragraphCount(model: StatsModel): number {
  return blocksOf(model).length;
}

export interface DocumentStats {
  words: number;
  characters: number;
  paragraphs: number;
}

export function getStats(model: StatsModel): DocumentStats {
  return { words: wordCount(model), characters: charCount(model), paragraphs: paragraphCount(model) };
}

/** Debounced live statistics; the default delay is 300ms. */
export class StatsUpdater {
  private timer?: ReturnType<typeof setTimeout>;
  private readonly delay: number;
  private readonly update: (stats: DocumentStats) => void;

  constructor(update: (stats: DocumentStats) => void, delay = 300) {
    this.update = update;
    this.delay = delay;
  }

  schedule(model: StatsModel): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.update(getStats(model));
    }, this.delay);
  }

  flush(model: StatsModel): DocumentStats {
    this.cancel();
    const stats = getStats(model);
    this.update(stats);
    return stats;
  }

  cancel(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }
}

export function debounceStats(update: (stats: DocumentStats) => void, delay = 300): StatsUpdater {
  return new StatsUpdater(update, delay);
}
