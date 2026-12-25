/**
 * GridSight Number Format Parser and Built-in Formats (US00214).
 * Parses format strings and applies formatting to cell values.
 */

// Built-in format strings
export const BuiltInFormats = {
  GENERAL: 'General',
  NUMBER: '0.00',
  NUMBER_INT: '0',
  CURRENCY: '$#,##0.00',
  CURRENCY_INT: '$#,##0',
  CURRENCY_PARENS: '($#,##0.00)',
  PERCENT: '0%',
  PERCENT_DECIMAL: '0.00%',
  DATE_SHORT: 'mm/dd/yyyy',
  DATE_LONG: 'dddd, mmmm d, yyyy',
  DATE_ISO: 'yyyy-mm-dd',
  TIME: 'h:mm:ss AM/PM',
  DATETIME: 'mm/dd/yyyy h:mm:ss AM/PM',
  SCIENTIFIC: '0.00E+00',
  FRACTION: '# ?/?',
  TEXT: '@',
  ACCOUNTING: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@)',
  COMMA: '#,##0.00',
  COMMA_INT: '#,##0',
};

/**
 * FormatParser - parses and applies number format strings.
 */
export class FormatParser {
  constructor(formatString = 'General') {
    this.formatString = formatString;
    this.parsed = this.parse(formatString);
  }

  /**
   * Parse a format string into sections.
   * Format strings can have up to 4 sections separated by semicolons:
   * positive;negative;zero;text
   */
  parse(formatString) {
    if (!formatString || formatString === 'General') {
      return { sections: ['General'], type: 'general' };
    }

    // Split by semicolon, but not within quotes or brackets
    const sections = this.splitFormatSections(formatString);
    
    return {
      sections,
      type: this.detectFormatType(sections[0]),
      original: formatString,
    };
  }

  /**
   * Split format string into sections, respecting quoted strings and brackets.
   */
  splitFormatSections(formatString) {
    const sections = [];
    let current = '';
    let inQuote = false;
    let inBracket = false;
    let quoteChar = '';

    for (let i = 0; i < formatString.length; i++) {
      const char = formatString[i];
      const nextChar = formatString[i + 1];

      if ((char === '"' || char === "'") && !inBracket) {
        if (!inQuote) {
          inQuote = true;
          quoteChar = char;
        } else if (char === quoteChar) {
          inQuote = false;
          quoteChar = '';
        }
        current += char;
      } else if (char === '[' && !inQuote) {
        inBracket = true;
        current += char;
      } else if (char === ']' && !inQuote) {
        inBracket = false;
        current += char;
      } else if (char === ';' && !inQuote && !inBracket) {
        sections.push(current);
        current = '';
      } else {
        current += char;
      }
    }

    if (current) sections.push(current);

    // Handle missing sections
    // 1 section: all use same format
    // 2 sections: positive/zero, negative
    // 3 sections: positive, negative, zero
    // 4 sections: positive, negative, zero, text
    while (sections.length < 4) {
      if (sections.length === 1) sections.push(sections[0]); // negative = positive
      else if (sections.length === 2) sections.push(sections[0]); // zero = positive
      else sections.push('@'); // text = @
    }

    return sections.slice(0, 4);
  }

  /**
   * Detect the type of format from the first section.
   */
  detectFormatType(section) {
    if (!section || section === 'General') return 'general';
    if (section === '@') return 'text';
    
    // Check for percentage
    if (section.includes('%')) return 'percent';
    
    // Check for currency
    if (section.includes('$') || section.includes('€') || section.includes('£') || section.includes('¥')) {
      return 'currency';
    }
    
    // Check for date/time patterns
    if (this.hasDateTimeTokens(section)) return 'datetime';
    
    // Check for scientific
    if (section.includes('E+') || section.includes('E-') || section.includes('e+') || section.includes('e-')) {
      return 'scientific';
    }
    
    // Check for fraction
    if (section.includes('?/?') || section.includes('# ?/?')) return 'fraction';
    
    // Default to number
    return 'number';
  }

  /**
   * Check if section contains date/time tokens.
   */
  hasDateTimeTokens(section) {
    const dateTimeTokens = ['yyyy', 'yy', 'mmmm', 'mmm', 'mm', 'm', 'dddd', 'ddd', 'dd', 'd', 
                           'hh', 'h', 'mm', 'm', 'ss', 's', 'AM/PM', 'am/pm', 'A/P'];
    return dateTimeTokens.some(token => section.includes(token));
  }

  /**
   * Format a value according to the parsed format.
   */
  format(value) {
    if (value === undefined || value === null || value === '') {
      return '';
    }

    // Handle error values
    if (typeof value === 'string' && value.startsWith('#')) {
      return value;
    }

    // Handle Date objects
    if (value instanceof Date) {
      return this.formatDate(value);
    }

    // Handle boolean
    if (typeof value === 'boolean') {
      return value ? 'TRUE' : 'FALSE';
    }

    // Handle text format
    if (this.parsed.type === 'text') {
      return String(value);
    }

    // Convert to number for numeric formats
    const num = this.toNumber(value);
    if (num === null) {
      return String(value);
    }

    // Select appropriate section based on value
    const sectionIndex = this.getSectionIndex(num);
    const section = this.parsed.sections[sectionIndex];

    // Apply formatting based on type
    switch (this.parsed.type) {
      case 'percent':
        return this.formatPercent(num, section);
      case 'currency':
        return this.formatCurrency(num, section);
      case 'datetime':
        return this.formatDateTime(num, section);
      case 'scientific':
        return this.formatScientific(num, section);
      case 'fraction':
        return this.formatFraction(num, section);
      case 'number':
      default:
        return this.formatNumber(num, section);
    }
  }

  /**
   * Get section index based on value sign.
   */
  getSectionIndex(num) {
    if (num > 0) return 0;      // positive
    if (num < 0) return 1;      // negative
    return 2;                   // zero
  }

  /**
   * Convert value to number.
   */
  toNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (value instanceof Date) return value.getTime();
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed === '') return null;
      const num = Number(trimmed);
      return Number.isFinite(num) ? num : null;
    }
    return null;
  }

  /**
   * Format as number with custom format string.
   */
  formatNumber(num, format) {
    // Handle General format
    if (format === 'General') {
      return String(num);
    }

    // Parse format for decimal places, thousands separator, etc.
    const { hasThousands, decimalPlaces, prefix, suffix, negativePrefix, negativeSuffix } = this.analyzeNumberFormat(format);
    
    const isNegative = num < 0;
    const absNum = Math.abs(num);
    
    // Round to decimal places
    const rounded = decimalPlaces >= 0 ? absNum.toFixed(decimalPlaces) : String(absNum);
    const [intPart, decPart] = rounded.split('.');
    
    // Add thousands separator
    let formattedInt = intPart;
    if (hasThousands) {
      formattedInt = this.addThousandsSeparator(intPart);
    }
    
    // Build result
    let result = formattedInt;
    if (decPart !== undefined) {
      result += '.' + decPart;
    }
    
    // Add prefix/suffix
    if (isNegative) {
      result = (negativePrefix || prefix || '') + result + (negativeSuffix || suffix || '');
    } else {
      result = (prefix || '') + result + (suffix || '');
    }
    
    return result;
  }

  /**
   * Analyze number format string for components.
   */
  analyzeNumberFormat(format) {
    let hasThousands = false;
    let decimalPlaces = -1;
    let prefix = '';
    let suffix = '';
    let negativePrefix = '';
    let negativeSuffix = '';

    // Check for thousands separator
    if (format.includes(',')) {
      hasThousands = true;
    }

    // Find decimal point
    const decimalIndex = format.indexOf('.');
    if (decimalIndex >= 0) {
      // Count zeros or # after decimal
      let count = 0;
      for (let i = decimalIndex + 1; i < format.length; i++) {
        if (format[i] === '0' || format[i] === '#' || format[i] === '?') {
          count++;
        } else {
          break;
        }
      }
      decimalPlaces = count;
    }

    // Extract prefix (before first digit placeholder)
    const firstPlaceholder = format.search(/[0#?]/);
    if (firstPlaceholder > 0) {
      prefix = format.substring(0, firstPlaceholder);
    }

    // Extract suffix (after last digit placeholder)
    const lastPlaceholder = format.lastIndexOfAny ? format.lastIndexOfAny(['0', '#', '?']) : 
      Math.max(format.lastIndexOf('0'), format.lastIndexOf('#'), format.lastIndexOf('?'));
    if (lastPlaceholder >= 0 && lastPlaceholder < format.length - 1) {
      suffix = format.substring(lastPlaceholder + 1);
    }

    return { hasThousands, decimalPlaces, prefix, suffix, negativePrefix, negativeSuffix };
  }

  /**
   * Add thousands separator to integer part.
   */
  addThousandsSeparator(intPart) {
    const isNegative = intPart.startsWith('-');
    const digits = isNegative ? intPart.slice(1) : intPart;
    const parts = [];
    for (let i = digits.length; i > 0; i -= 3) {
      const start = Math.max(0, i - 3);
      parts.unshift(digits.slice(start, i));
    }
    return (isNegative ? '-' : '') + parts.join(',');
  }

  /**
   * Format as percentage.
   */
  formatPercent(num, format) {
    // Percentage multiplies by 100 and adds %
    const percentValue = num * 100;
    
    // Remove % from format for number formatting
    const numberFormat = format.replace('%', '');
    
    // If the number format has no decimal places (like '0'), round to integer
    let formatted;
    if (numberFormat === '0' || numberFormat === '#,##0' || numberFormat === '#,##0') {
      formatted = Math.round(percentValue).toString();
    } else {
      formatted = this.formatNumber(percentValue, numberFormat);
    }
    
    return formatted + '%';
  }

  /**
   * Format as currency.
   */
  formatCurrency(num, format) {
    // Extract currency symbol
    const currencyMatch = format.match(/[$€£¥]/);
    const symbol = currencyMatch ? currencyMatch[0] : '$';
    
    // Remove currency symbol for number formatting
    const numberFormat = format.replace(/[$€£¥]/, '');
    
    const formatted = this.formatNumber(num, numberFormat);
    
    // Insert symbol at the right position
    if (formatted.startsWith('-')) {
      return '-' + symbol + formatted.slice(1);
    }
    return symbol + formatted;
  }

  /**
   * Format as date/time.
   */
  formatDateTime(num, format) {
    // Excel stores dates as days since 1900-01-01 (with 1900 leap year bug)
    // JavaScript Date uses milliseconds since 1970-01-01
    const date = this.excelSerialToDate(num);
    if (!date) return String(num);
    return this.formatDate(date, format);
  }

  /**
   * Convert Excel serial number to JavaScript Date.
   */
  excelSerialToDate(serial) {
    // Excel epoch: 1900-01-01 (day 1)
    // JS epoch: 1970-01-01
    // Difference: 25569 days
    // Excel has a bug: treats 1900 as leap year
    const daysOffset = 25569;
    const msPerDay = 86400000;
    
    let days = serial - daysOffset;
    
    // Adjust for Excel 1900 leap year bug
    if (serial > 60) {
      days -= 1; // Skip Feb 29, 1900
    }
    
    const ms = days * msPerDay;
    const date = new Date(ms);
    
    if (isNaN(date.getTime())) return null;
    return date;
  }

  /**
   * Format a Date object.
   */
  formatDate(date, format = 'mm/dd/yyyy') {
    if (!(date instanceof Date) || isNaN(date.getTime())) {
      return '';
    }

    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const hours = date.getHours();
    const minutes = date.getMinutes();
    const seconds = date.getSeconds();
    const dayOfWeek = date.getDay();

    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
                       'July', 'August', 'September', 'October', 'November', 'December'];
    const monthNamesShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                            'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dayNamesShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    let result = format;

    // Year
    result = result.replace('yyyy', String(year));
    result = result.replace('yy', String(year).slice(-2));

    // Month - do longer patterns first
    result = result.replace('mmmm', monthNames[month - 1]);
    result = result.replace('mmm', monthNamesShort[month - 1]);
    result = result.replace('mm', String(month).padStart(2, '0'));

    // Day - do longer patterns first
    result = result.replace('dddd', dayNames[dayOfWeek]);
    result = result.replace('ddd', dayNamesShort[dayOfWeek]);
    result = result.replace('dd', String(day).padStart(2, '0'));

    // Single d for day (but not dd or ddd or dddd) - use word boundary
    result = result.replace(/\bd\b/g, String(day));

    // Single m for month (but not mm or mmm or mmmm) - use word boundary
    result = result.replace(/\bm\b/g, String(month));

    // Hours
    const hours12 = hours % 12 || 12;
    const isPM = hours >= 12;
    result = result.replace('hh', String(hours).padStart(2, '0'));
    result = result.replace('h', String(hours));
    result = result.replace('HH', String(hours).padStart(2, '0'));
    result = result.replace('H', String(hours));

    // Minutes (in time context) - do after month to avoid conflict
    result = result.replace('mm', String(minutes).padStart(2, '0'));

    // Seconds
    result = result.replace('ss', String(seconds).padStart(2, '0'));
    result = result.replace('s', String(seconds));

    // AM/PM
    result = result.replace('AM/PM', isPM ? 'PM' : 'AM');
    result = result.replace('am/pm', isPM ? 'pm' : 'am');
    result = result.replace('A/P', isPM ? 'P' : 'A');

    return result;
  }

  /**
   * Format as scientific notation.
   */
  formatScientific(num, format) {
    // Simple implementation
    return num.toExponential(2);
  }

  /**
   * Format as fraction.
   */
  formatFraction(num, format) {
    // Simple implementation - find closest fraction with denominator <= 99
    const tolerance = 1e-10;
    const sign = num < 0 ? '-' : '';
    const absNum = Math.abs(num);
    const intPart = Math.floor(absNum);
    const fracPart = absNum - intPart;

    if (fracPart < tolerance) {
      return sign + String(intPart);
    }

    let bestNum = 1;
    let bestDen = 1;
    let bestDiff = Math.abs(fracPart - 1);

    for (let den = 2; den <= 99; den++) {
      for (let num_ = 1; num_ < den; num_++) {
        const diff = Math.abs(fracPart - num_ / den);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestNum = num_;
          bestDen = den;
        }
      }
    }

    if (intPart === 0) {
      return sign + `${bestNum}/${bestDen}`;
    }
    return sign + `${intPart} ${bestNum}/${bestDen}`;
  }

  /**
   * Get the format string.
   */
  getFormatString() {
    return this.formatString;
  }

  /**
   * Set a new format string.
   */
  setFormatString(formatString) {
    this.formatString = formatString;
    this.parsed = this.parse(formatString);
  }
}

/**
 * Create a FormatParser for a built-in format.
 */
export function createFormatParser(formatName) {
  const formatString = BuiltInFormats[formatName.toUpperCase()] || formatName;
  return new FormatParser(formatString);
}

/**
 * Format a value with a built-in format name.
 */
export function formatValue(value, formatName) {
  const parser = createFormatParser(formatName);
  return parser.format(value);
}

/**
 * Detect the best format for a value.
 */
export function detectFormat(value) {
  if (value instanceof Date) return BuiltInFormats.DATE_SHORT;
  if (typeof value === 'number') {
    if (Number.isInteger(value)) return BuiltInFormats.NUMBER_INT;
    if (value >= 0 && value <= 1 && value !== 0 && value !== 1) return BuiltInFormats.PERCENT;
    return BuiltInFormats.NUMBER;
  }
  if (typeof value === 'string') {
    // Check if it looks like a date
    if (/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/.test(value)) return BuiltInFormats.DATE_SHORT;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return BuiltInFormats.DATE_ISO;
  }
  return BuiltInFormats.GENERAL;
}

// Add lastIndexOfAny polyfill for String
if (!String.prototype.lastIndexOfAny) {
  String.prototype.lastIndexOfAny = function(chars) {
    let maxIndex = -1;
    for (const char of chars) {
      const idx = this.lastIndexOf(char);
      if (idx > maxIndex) maxIndex = idx;
    }
    return maxIndex;
  };
}