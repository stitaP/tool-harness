/**
 * Shared String Table for XLSX export (US00215).
 * Deduplicates strings across the workbook for efficient storage.
 */

const XML_ENTITIES = {
  amp: '&amp;',
  lt: '&lt;',
  gt: '&gt;',
  quot: '&quot;',
  apos: '&apos;',
};

function escapeXml(value) {
  return String(value)
    .replace(/&/g, XML_ENTITIES.amp)
    .replace(/</g, XML_ENTITIES.lt)
    .replace(/>/g, XML_ENTITIES.gt)
    .replace(/"/g, XML_ENTITIES.quot)
    .replace(/'/g, XML_ENTITIES.apos);
}

/**
 * SharedStringTable manages deduplication of strings across all sheets.
 * Provides index-based lookup for writing cell references to shared strings.
 */
export class SharedStringTable {
  constructor() {
    this.strings = [];
    this.stringToIndex = new Map();
  }

  /**
   * Add a string to the table, returning its index.
   * If the string already exists, returns the existing index.
   * @param {string} value - The string to add
   * @returns {number} The index of the string in the shared string table
   */
  add(value) {
    const str = String(value);
    const existing = this.stringToIndex.get(str);
    if (existing !== undefined) {
      return existing;
    }
    const index = this.strings.length;
    this.strings.push(str);
    this.stringToIndex.set(str, index);
    return index;
  }

  /**
   * Get the index of a string if it exists.
   * @param {string} value - The string to look up
   * @returns {number|undefined} The index or undefined if not found
   */
  getIndex(value) {
    return this.stringToIndex.get(String(value));
  }

  /**
   * Get all strings in the table.
   * @returns {string[]} Array of all unique strings
   */
  getAll() {
    return [...this.strings];
  }

  /**
   * Get the count of unique strings.
   * @returns {number} Number of unique strings
   */
  get count() {
    return this.strings.length;
  }

  /**
   * Generate the XML for the shared strings table.
   * @returns {string} XML content for sharedStrings.xml
   */
  toXml() {
    const siEntries = this.strings.map(str => {
      const escaped = escapeXml(str);
      return `<si><t xml:space="preserve">${escaped}</t></si>`;
    }).join('');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.strings.length}" uniqueCount="${this.strings.length}">
${siEntries}
</sst>`;
  }
}

/**
 * Create a shared string table from an array of strings.
 * @param {string[]} strings - Array of strings (may contain duplicates)
 * @returns {SharedStringTable} Populated shared string table
 */
export function createSharedStringTable(strings) {
  const table = new SharedStringTable();
  for (const str of strings) {
    table.add(str);
  }
  return table;
}

export default SharedStringTable;