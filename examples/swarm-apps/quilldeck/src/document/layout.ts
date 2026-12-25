/**
 * Page layout configuration for QuillDeck documents.
 * Includes page size, margins, headers/footers with page numbers.
 */

import type { Run } from './model.ts';

/** Supported page sizes */
export type PageSize = 'A4' | 'Letter';

/** Default page size - TODO_OWNER: confirm with owner */
export const DEFAULT_PAGE_SIZE: PageSize = 'A4';

/** Default margins in inches */
export interface PageMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const DEFAULT_MARGINS: PageMargins = {
  top: 1,
  right: 1,
  bottom: 1,
  left: 1,
};

/** Page number format options */
export type PageNumberFormat = 'arabic' | 'roman' | 'upper-alpha' | 'lower-alpha';

/** Header/Footer content: an array of runs */
export type HeaderFooterContent = Run[];

/** Serialized header/footer */
export interface SerializedHeaderFooter {
  left?: string;
  center?: string;
  right?: string;
}

/** Serialized page layout */
export interface SerializedPageLayout {
  pageSize: PageSize;
  margins: PageMargins;
  headerLeft: SerializedHeaderFooter;
  headerCenter: SerializedHeaderFooter;
  headerRight: SerializedHeaderFooter;
  footerLeft: SerializedHeaderFooter;
  footerCenter: SerializedHeaderFooter;
  footerRight: SerializedHeaderFooter;
  pageNumberFormat: PageNumberFormat;
}

/**
 * PageLayout manages page size, margins, headers, footers, and page numbering.
 */
export class PageLayout {
  pageSize: PageSize;
  margins: PageMargins;
  headerLeft: Run[];
  headerCenter: Run[];
  headerRight: Run[];
  footerLeft: Run[];
  footerCenter: Run[];
  footerRight: Run[];
  pageNumberFormat: PageNumberFormat;

  constructor(options?: Partial<PageLayout> & { pageSize?: PageSize }) {
    this.pageSize = options?.pageSize ?? DEFAULT_PAGE_SIZE;
    this.margins = options?.margins ?? { ...DEFAULT_MARGINS };
    this.headerLeft = options?.headerLeft ?? [];
    this.headerCenter = options?.headerCenter ?? [];
    this.headerRight = options?.headerRight ?? [];
    this.footerLeft = options?.footerLeft ?? [];
    this.footerCenter = options?.footerCenter ?? [];
    this.footerRight = options?.footerRight ?? [];
    this.pageNumberFormat = options?.pageNumberFormat ?? 'arabic';
  }

  /** Get margin as CSS string (e.g., "1in") */
  getMarginCSS(): string {
    return `${this.margins.top}in ${this.margins.right}in ${this.margins.bottom}in ${this.margins.left}in`;
  }

  /** Get @page CSS rule string */
  getPageCSS(): string {
    return `@page { size: ${this.pageSize}; margin: ${this.getMarginCSS()}; }`;
  }

  /** Convert page number to string based on format */
  formatPageNumber(pageNum: number): string {
    switch (this.pageNumberFormat) {
      case 'arabic':
        return String(pageNum);
      case 'roman':
        return this.toRoman(pageNum);
      case 'upper-alpha':
        return this.toAlpha(pageNum, true);
      case 'lower-alpha':
        return this.toAlpha(pageNum, false);
      default:
        return String(pageNum);
    }
  }

  private toRoman(num: number): string {
    const numerals = [
      [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
      [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
      [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
    ];
    let result = '';
    let n = num;
    for (const [value, letter] of numerals) {
      while (n >= value) {
        result += letter;
        n -= value;
      }
    }
    return result;
  }

  private toAlpha(num: number, upper: boolean): string {
    let result = '';
    let n = num;
    while (n > 0) {
      n--;
      result = String.fromCharCode(65 + (n % 26)) + result;
      n = Math.floor(n / 26);
    }
    return upper ? result : result.toLowerCase();
  }

  /** Serialize to JSON */
  toJSON(): SerializedPageLayout {
    return {
      pageSize: this.pageSize,
      margins: { ...this.margins },
      headerLeft: this.headerLeft.map(r => r.toJSON()),
      headerCenter: this.headerCenter.map(r => r.toJSON()),
      headerRight: this.headerRight.map(r => r.toJSON()),
      footerLeft: this.footerLeft.map(r => r.toJSON()),
      footerCenter: this.footerCenter.map(r => r.toJSON()),
      footerRight: this.footerRight.map(r => r.toJSON()),
      pageNumberFormat: this.pageNumberFormat,
    };
  }

  /** Deserialize from JSON */
  static fromJSON(data: SerializedPageLayout | PageLayout): PageLayout {
    if (!data || typeof data !== 'object') {
      throw new TypeError('PageLayout.fromJSON expects an object');
    }
    const d = data as SerializedPageLayout;
    return new PageLayout({
      pageSize: d.pageSize,
      margins: d.margins,
      headerLeft: d.headerLeft.map((h: any) => Run.fromJSON(h)),
      headerCenter: d.headerCenter.map((h: any) => Run.fromJSON(h)),
      headerRight: d.headerRight.map((h: any) => Run.fromJSON(h)),
      footerLeft: d.footerLeft.map((h: any) => Run.fromJSON(h)),
      footerCenter: d.footerCenter.map((h: any) => Run.fromJSON(h)),
      footerRight: d.footerRight.map((h: any) => Run.fromJSON(h)),
      pageNumberFormat: d.pageNumberFormat,
    });
  }
}