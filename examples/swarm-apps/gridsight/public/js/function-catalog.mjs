// GridSight function catalog: name, category, syntax and a one-line description for every function a formula can use.
// Shown in the Functions panel and in the formula bar's suggestions. Optional arguments are in [brackets].

const F = (category, list) => list.map(([syntax, description]) => ({ name: syntax.slice(0, syntax.indexOf('(')), category, syntax, description }));

export const FUNCTION_CATALOG = [
  ...F('Math', [
    ['SUM(number1, [number2], …)', 'Adds all the numbers in the ranges and values.'],
    ['SUMIF(range, criteria, [sum_range])', 'Adds the cells that meet one condition, e.g. ">100".'],
    ['SUMIFS(sum_range, range1, criteria1, …)', 'Adds the cells that meet several conditions.'],
    ['SUMPRODUCT(array1, [array2], …)', 'Multiplies matching items and adds the products.'],
    ['SUMSQ(number1, [number2], …)', 'Adds the squares of the numbers.'],
    ['PRODUCT(number1, [number2], …)', 'Multiplies all the numbers.'],
    ['ROUND(number, digits)', 'Rounds a number to a number of digits.'],
    ['ROUNDUP(number, digits)', 'Rounds a number up, away from zero.'],
    ['ROUNDDOWN(number, digits)', 'Rounds a number down, toward zero.'],
    ['INT(number)', 'Rounds down to the nearest whole number.'],
    ['TRUNC(number, [digits])', 'Cuts off the decimal part of a number.'],
    ['CEILING(number, significance)', 'Rounds up to the nearest multiple.'],
    ['FLOOR(number, significance)', 'Rounds down to the nearest multiple.'],
    ['ABS(number)', 'The number without its sign.'],
    ['SIGN(number)', '1 for positive, -1 for negative, 0 for zero.'],
    ['MOD(number, divisor)', 'The remainder after division.'],
    ['POWER(number, power)', 'A number raised to a power.'],
    ['SQRT(number)', 'The square root.'],
    ['SQRTPI(number)', 'The square root of number × π.'],
    ['EXP(number)', 'e raised to a power.'],
    ['LN(number)', 'The natural logarithm.'],
    ['LOG(number, [base])', 'The logarithm in a base (10 if left out).'],
    ['LOG10(number)', 'The base-10 logarithm.'],
    ['PI()', 'The number π.'],
    ['EVEN(number)', 'Rounds up to the nearest even whole number.'],
    ['ODD(number)', 'Rounds up to the nearest odd whole number.'],
    ['FACT(number)', 'The factorial of a number.'],
    ['COMBIN(n, k)', 'The number of ways to choose k items from n.'],
    ['PERMUT(n, k)', 'The number of ordered arrangements of k items from n.'],
    ['GCD(number1, [number2], …)', 'The greatest common divisor.'],
    ['LCM(number1, [number2], …)', 'The least common multiple.'],
    ['DEGREES(angle)', 'Converts radians to degrees.'],
    ['RADIANS(angle)', 'Converts degrees to radians.'],
    ['RAND()', 'A random number between 0 and 1.'],
    ['RANDBETWEEN(bottom, top)', 'A random whole number between two numbers.'],
  ]),
  ...F('Statistics', [
    ['AVERAGE(number1, [number2], …)', 'The average (mean) of the numbers.'],
    ['AVERAGEIF(range, criteria, [average_range])', 'The average of the cells that meet one condition.'],
    ['AVERAGEIFS(average_range, range1, criteria1, …)', 'The average of the cells that meet several conditions.'],
    ['COUNT(value1, [value2], …)', 'Counts the cells that hold numbers.'],
    ['COUNTA(value1, [value2], …)', 'Counts the cells that are not empty.'],
    ['COUNTBLANK(range)', 'Counts the empty cells.'],
    ['COUNTIF(range, criteria)', 'Counts the cells that meet one condition.'],
    ['COUNTIFS(range1, criteria1, …)', 'Counts the cells that meet several conditions.'],
    ['MIN(number1, [number2], …)', 'The smallest number.'],
    ['MAX(number1, [number2], …)', 'The largest number.'],
    ['MEDIAN(number1, [number2], …)', 'The middle number.'],
    ['MODE(number1, [number2], …)', 'The most frequent number.'],
    ['LARGE(array, k)', 'The k-th largest number.'],
    ['SMALL(array, k)', 'The k-th smallest number.'],
    ['RANK(number, ref, [order])', 'The rank of a number in a list.'],
    ['PERCENTILE(array, k)', 'The k-th percentile (k between 0 and 1).'],
    ['QUARTILE(array, quart)', 'A quartile (0 to 4) of the numbers.'],
    ['STDEV(number1, [number2], …)', 'Standard deviation of a sample.'],
    ['STDEVP(number1, [number2], …)', 'Standard deviation of a whole population.'],
    ['VAR(number1, [number2], …)', 'Variance of a sample.'],
    ['VARP(number1, [number2], …)', 'Variance of a whole population.'],
    ['GEOMEAN(number1, [number2], …)', 'The geometric mean.'],
    ['HARMEAN(number1, [number2], …)', 'The harmonic mean.'],
    ['TRIMMEAN(array, percent)', 'The mean after leaving out a share of the highest and lowest values.'],
  ]),
  ...F('Logical', [
    ['IF(condition, value_if_true, [value_if_false])', 'One value when a condition is true, another when it is false.'],
    ['IFS(condition1, value1, [condition2, value2], …)', 'The value of the first condition that is true.'],
    ['SWITCH(expression, value1, result1, …, [default])', 'Picks a result by matching a value.'],
    ['IFERROR(value, value_if_error)', 'A fallback when the value is an error.'],
    ['IFNA(value, value_if_na)', 'A fallback when the value is #N/A.'],
    ['AND(logical1, [logical2], …)', 'TRUE when every condition is true.'],
    ['OR(logical1, [logical2], …)', 'TRUE when any condition is true.'],
    ['XOR(logical1, [logical2], …)', 'TRUE when an odd number of conditions are true.'],
    ['NOT(logical)', 'Reverses TRUE and FALSE.'],
    ['TRUE()', 'The value TRUE.'],
    ['FALSE()', 'The value FALSE.'],
  ]),
  ...F('Lookup', [
    ['VLOOKUP(lookup_value, table, column, [approximate])', 'Finds a value in the first column and returns one from another column.'],
    ['HLOOKUP(lookup_value, table, row, [approximate])', 'Finds a value in the first row and returns one from another row.'],
    ['XLOOKUP(lookup_value, lookup_array, return_array, [if_not_found])', 'Finds a value and returns the matching item from another range.'],
    ['INDEX(range, row, [column])', 'The value at a row and column of a range.'],
    ['MATCH(lookup_value, range, [match_type])', 'The position of a value in a range.'],
  ]),
  ...F('Dynamic arrays', [
    ['UNIQUE(range)', 'The distinct values of a range.'],
    ['SORT(range, [sort_index], [order])', 'A range sorted.'],
    ['FILTER(range, include, [if_empty])', 'The rows of a range that meet a condition.'],
    ['SEQUENCE(rows, [columns], [start], [step])', 'A list of numbers in sequence.'],
  ]),
  ...F('Text', [
    ['CONCAT(text1, [text2], …)', 'Joins text together.'],
    ['CONCATENATE(text1, [text2], …)', 'Joins text together.'],
    ['TEXTJOIN(delimiter, ignore_empty, text1, …)', 'Joins text with a separator between the items.'],
    ['LEFT(text, [count])', 'The first characters of a text.'],
    ['RIGHT(text, [count])', 'The last characters of a text.'],
    ['MID(text, start, count)', 'Characters from the middle of a text.'],
    ['LEN(text)', 'The number of characters.'],
    ['FIND(find_text, within_text, [start])', 'The position of a text inside another (case-sensitive).'],
    ['SEARCH(find_text, within_text, [start])', 'The position of a text inside another (any case).'],
    ['REPLACE(text, start, count, new_text)', 'Replaces characters at a position.'],
    ['SUBSTITUTE(text, old_text, new_text, [instance])', 'Replaces one text with another.'],
    ['REPT(text, times)', 'Repeats a text.'],
    ['UPPER(text)', 'Text in capital letters.'],
    ['LOWER(text)', 'Text in small letters.'],
    ['TRIM(text)', 'Text without extra spaces.'],
    ['EXACT(text1, text2)', 'TRUE when two texts are exactly the same.'],
    ['TEXT(value, format)', 'A number shown in a format, e.g. "#,##0.00".'],
    ['VALUE(text)', 'Turns text that looks like a number into a number.'],
  ]),
  ...F('Information', [
    ['ISBLANK(value)', 'TRUE when the cell is empty.'],
    ['ISNUMBER(value)', 'TRUE when the value is a number.'],
    ['ISTEXT(value)', 'TRUE when the value is text.'],
    ['ISNONTEXT(value)', 'TRUE when the value is not text.'],
    ['ISLOGICAL(value)', 'TRUE when the value is TRUE or FALSE.'],
    ['ISERROR(value)', 'TRUE when the value is any error.'],
    ['ISERR(value)', 'TRUE when the value is an error other than #N/A.'],
    ['ISNA(value)', 'TRUE when the value is #N/A.'],
    ['ERROR.TYPE(error)', 'A number for the kind of error.'],
    ['NA()', 'The #N/A error.'],
  ]),
  ...F('Machine learning', [
    ['ML.FORECAST(series, periods, season_length)', 'Forecasts the next values of a series (Holt-Winters), e.g. =ML.FORECAST(B2:B25,1,12).'],
    ['ML.REGRESS(x_range, y_range)', 'Fits a straight line to the data: coefficients, R² and predictions.'],
    ['ML.KMEANS(range, k)', 'Groups the rows into k clusters.'],
  ]),
];

export const FUNCTION_CATEGORIES = [...new Set(FUNCTION_CATALOG.map((f) => f.category))];

/** Catalog entries whose name starts with (then contains) the text typed, best first. */
export function suggestFunctions(prefix, limit = 8) {
  const p = String(prefix ?? '').toUpperCase();
  if (!p) return [];
  const starts = FUNCTION_CATALOG.filter((f) => f.name.startsWith(p));
  const contains = FUNCTION_CATALOG.filter((f) => !f.name.startsWith(p) && f.name.includes(p));
  return [...starts, ...contains].slice(0, limit);
}

export const findFunction = (name) => FUNCTION_CATALOG.find((f) => f.name === String(name ?? '').toUpperCase()) ?? null;

/** The function call the caret is inside, and which argument it is on: "=ROUND(A1, |" → { name: 'ROUND', arg: 1 }. */
export function callAtCaret(text, caret = String(text ?? '').length) {
  const s = String(text ?? '').slice(0, caret);
  const stack = [];
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') { quoted = !quoted; continue; }
    if (quoted) continue;
    if (ch === '(') {
      const m = /([A-Za-z][A-Za-z0-9.]*)\s*$/.exec(s.slice(0, i));
      stack.push({ name: m ? m[1].toUpperCase() : '', arg: 0 });
    } else if (ch === ')') stack.pop();
    else if (ch === ',' && stack.length) stack[stack.length - 1].arg++;
  }
  return stack.at(-1) ?? null;
}

/** The function name being typed right before the caret ("=SU|" → "SU"), or '' when the caret is not on a name. */
export function nameAtCaret(text, caret = String(text ?? '').length) {
  const s = String(text ?? '').slice(0, caret);
  if (!s.startsWith('=')) return '';
  const m = /(?:^=|[(,+\-*/^&=<>\s])([A-Za-z][A-Za-z0-9.]*)$/.exec(s);
  return m ? m[1] : '';
}

/** Split "ROUND(number, digits)" into its argument names. */
export function syntaxArgs(syntax) {
  const inner = syntax.slice(syntax.indexOf('(') + 1, syntax.lastIndexOf(')'));
  return inner ? inner.split(/,\s*/) : [];
}
