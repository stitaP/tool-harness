/**
 * Shared format parser for TEXT function (US0025).
 * Parses Excel-like number and date format codes.
 * Used by TEXT function and will be shared with E2-S8 and E2-S9.
 */

import type { CellValue } from '../grid/types.ts';

/**
 * Format a number according to an Excel-like format code.
 * Supports basic number formats: 0, #, ., ,, %, E
 */
export function formatNumber(value: number, formatCode: string): string {
  if (!formatCode) return String(value);

  const isPercent = formatCode.includes('%');
  let numValue = value;
  let fmt = formatCode.replace(/%/g, '');

  if (isPercent) {
    numValue = value * 100;
  }

  // Scientific notation
  const sciMatch = fmt.match(/^([0#]+)(\.[0#]+)?[Ee](\+?[0#]+)$/);
  if (sciMatch) {
    const [, intPart, fracPart, expPart] = sciMatch;
    const expDigits = expPart.replace(/[^0#]/g, '').length;
    const expSign = expPart.includes('+') ? '+' : (expPart.includes('-') ? '-' : '');
    
    if (numValue === 0) {
      const frac = fracPart ? '.' + '0'.repeat(fracPart.length - 1) : '';
      return '0' + frac + 'E' + expSign + '0'.repeat(expDigits);
    }
    
    const absValue = Math.abs(numValue);
    const exponent = Math.floor(Math.log10(absValue));
    const mantissa = absValue / Math.pow(10, exponent);
    const fracDigits = fracPart ? fracPart.length - 1 : 0;
    
    const mantissaStr = mantissa.toFixed(fracDigits);
    const expStr = Math.abs(exponent).toString().padStart(expDigits, '0');
    const sign = numValue < 0 ? '-' : '';
    
    return sign + mantissaStr + 'E' + expSign + expStr;
  }

  // Thousands separator
  const hasComma = fmt.includes(',');

  // Split integer and fractional parts
  const dotIndex = fmt.indexOf('.');
  const intFmt = dotIndex >= 0 ? fmt.slice(0, dotIndex) : fmt;
  const fracFmt = dotIndex >= 0 ? fmt.slice(dotIndex + 1) : '';

  // Count placeholders
  const intZeros = (intFmt.match(/0/g) || []).length;
  const intHashes = (intFmt.match(/#/g) || []).length;
  const fracZeros = (fracFmt.match(/0/g) || []).length;
  const fracHashes = (fracFmt.match(/#/g) || []).length;

  const isNegative = numValue < 0;
  const absValue = Math.abs(numValue);

  // Round to fractional digits
  const totalFracDigits = fracZeros + fracHashes;
  const rounded = totalFracDigits > 0 
    ? Math.round(absValue * Math.pow(10, totalFracDigits)) / Math.pow(10, totalFracDigits)
    : Math.round(absValue);
  
  const intPart = Math.floor(rounded).toString();
  const fracPart = totalFracDigits > 0 
    ? (rounded - Math.floor(rounded)).toFixed(totalFracDigits).slice(2)
    : '';

  // Build integer part with leading zeros
  let intResult = intPart;
  if (intResult.length < intZeros) {
    intResult = '0'.repeat(intZeros - intResult.length) + intResult;
  }

  // Add thousands separators
  if (hasComma) {
    const groups = [];
    for (let i = intResult.length; i > 0; i -= 3) {
      groups.unshift(intResult.slice(Math.max(0, i - 3), i));
    }
    intResult = groups.join(',');
  }

  // Build fractional part
  let fracResult = '';
  if (fracZeros > 0 || fracHashes > 0) {
    fracResult = '.';
    let fracStr = fracPart.padEnd(fracZeros, '0');
    if (fracHashes > 0) {
      fracStr = fracStr.padEnd(fracZeros + fracHashes, '0').replace(/0+$/, '');
    }
    fracResult += fracStr;
  }

  let result = (isNegative ? '-' : '') + intResult + fracResult;

  if (isPercent) {
    result += '%';
  }

  return result;
}

/**
 * Format a date according to an Excel-like format code.
 */
export function formatDate(value: Date, formatCode: string): string {
  const year = value.getFullYear();
  const month = value.getMonth() + 1;
  const day = value.getDate();
  const hours = value.getHours();
  const minutes = value.getMinutes();
  const seconds = value.getSeconds();

  // 12-hour conversion: hours 0,12 -> 12; others -> hours % 12
  const hour12 = hours % 12 || 12;
  const ampm = hours >= 12 ? 'PM' : 'AM';

  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const monthNamesShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayNamesShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  let result = formatCode;

  // Year
  result = result.replace(/yyyy/g, String(year));
  result = result.replace(/yy/g, String(year).slice(-2));

  // Month - longer patterns first, but handle mm specially for time context
  result = result.replace(/mmmm/g, monthNames[month - 1]);
  result = result.replace(/mmm/g, monthNamesShort[month - 1]);
  
  // For mm: if in time context (has h/H), it's minutes; otherwise it's month
  if (formatCode.includes('h') || formatCode.includes('H')) {
    // Minutes: replace :mm first (preceded by colon), then remaining mm
    result = result.replace(/:mm/g, ':' + String(minutes).padStart(2, '0'));
    result = result.replace(/mm/g, String(month).padStart(2, '0'));
  } else {
    result = result.replace(/mm/g, String(month).padStart(2, '0'));
  }
  result = result.replace(/m(?![md])/g, String(month));

  // Day - longer patterns first
  result = result.replace(/dddd/g, dayNames[value.getDay()]);
  result = result.replace(/ddd/g, dayNamesShort[value.getDay()]);
  result = result.replace(/dd/g, String(day).padStart(2, '0'));
  result = result.replace(/d/g, String(day));

  // Hours - 24-hour first, then 12-hour
  result = result.replace(/HH/g, String(hours).padStart(2, '0'));
  result = result.replace(/hh/g, String(hour12).padStart(2, '0'));
  result = result.replace(/H/g, String(hours));
  result = result.replace(/h/g, String(hour12));

  // Seconds
  result = result.replace(/ss/g, String(seconds).padStart(2, '0'));
  result = result.replace(/s/g, String(seconds));

  // AM/PM
  result = result.replace(/AM\/PM/gi, ampm);
  result = result.replace(/A\/P/gi, ampm[0] + '/' + ampm[1]);
  result = result.replace(/AM/gi, ampm);
  result = result.replace(/PM/gi, ampm);

  return result;
}

/**
 * Main format function that dispatches based on value type.
 */
export function formatValue(value: CellValue, formatCode: string): string {
  // DEBUG
  console.error('[formatValue] value:', value, 'typeof:', typeof value, 'formatCode:', formatCode);
  
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return formatDate(value, formatCode);
  if (typeof value === 'number') {
    console.error('[formatValue] calling formatNumber');
    return formatNumber(value, formatCode);
  }
  return String(value);
}

export default formatValue;