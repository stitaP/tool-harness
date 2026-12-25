/**
 * GridSight Fill-Down Logic (US00214).
 * Detects patterns (linear, growth, date) and extends series.
 */

import { Sheet } from './sheet.mjs';
import { Workbook } from './workbook.mjs';

/**
 * Pattern types for fill detection.
 */
export const FillPattern = {
  LINEAR: 'linear',
  GROWTH: 'growth',
  DATE: 'date',
  CUSTOM: 'custom',
  NONE: 'none',
};

/**
 * Detect the pattern in a sequence of values.
 * @param {Array} values - Array of cell values
 * @returns {Object} Pattern info { type, step, startValue, confidence }
 */
export function detectPattern(values) {
  // Filter out null/undefined/empty values
  const validValues = values.filter(v => v !== undefined && v !== null && v !== '');
  
  if (validValues.length < 2) {
    return { type: FillPattern.NONE, step: 0, startValue: validValues[0], confidence: 0 };
  }

  // Check if all values are dates
  const allDates = validValues.every(v => v instanceof Date);
  if (allDates) {
    return detectDatePattern(validValues);
  }

  // Check if all values are numbers
  const allNumbers = validValues.every(v => typeof v === 'number' && Number.isFinite(v));
  if (allNumbers) {
    return detectNumericPattern(validValues);
  }

  // Check for string patterns (like "Jan", "Feb", "Mon", "Tue", etc.)
  const stringPattern = detectStringPattern(validValues);
  if (stringPattern.type !== FillPattern.NONE) {
    return stringPattern;
  }

  // Default: linear with step 1 for numbers, or just repeat last value
  if (allNumbers) {
    return { type: FillPattern.LINEAR, step: 1, startValue: validValues[validValues.length - 1], confidence: 0.3 };
  }

  return { type: FillPattern.CUSTOM, step: 0, startValue: validValues[validValues.length - 1], confidence: 0.1 };
}

/**
 * Detect numeric pattern (linear or growth).
 */
function detectNumericPattern(values) {
  if (values.length < 2) {
    return { type: FillPattern.NONE, step: 0, startValue: values[0], confidence: 0 };
  }

  // Check linear pattern (constant difference)
  const diffs = [];
  for (let i = 1; i < values.length; i++) {
    diffs.push(values[i] - values[i - 1]);
  }

  const allSameDiff = diffs.every(d => Math.abs(d - diffs[0]) < 1e-10);
  if (allSameDiff) {
    return { 
      type: FillPattern.LINEAR, 
      step: diffs[0], 
      startValue: values[values.length - 1], 
      confidence: 0.9 
    };
  }

  // Check growth pattern (constant ratio)
  const ratios = [];
  for (let i = 1; i < values.length; i++) {
    if (values[i - 1] !== 0) {
      ratios.push(values[i] / values[i - 1]);
    }
  }

  if (ratios.length > 0) {
    const allSameRatio = ratios.every(r => Math.abs(r - ratios[0]) < 1e-10);
    if (allSameRatio && ratios[0] > 0) {
      return { 
        type: FillPattern.GROWTH, 
        step: ratios[0], 
        startValue: values[values.length - 1], 
        confidence: 0.8 
      };
    }
  }

  // Check for quadratic or other polynomial patterns (simple case: second differences constant)
  if (values.length >= 3) {
    const secondDiffs = [];
    for (let i = 2; i < values.length; i++) {
      const d1 = values[i] - values[i - 1];
      const d0 = values[i - 1] - values[i - 2];
      secondDiffs.push(d1 - d0);
    }
    const allSameSecondDiff = secondDiffs.every(d => Math.abs(d - secondDiffs[0]) < 1e-10);
    if (allSameSecondDiff) {
      // Quadratic pattern - approximate as linear with average step
      const avgStep = (values[values.length - 1] - values[0]) / (values.length - 1);
      return { 
        type: FillPattern.LINEAR, 
        step: avgStep, 
        startValue: values[values.length - 1], 
        confidence: 0.6 
      };
    }
  }

  // Default to linear with average step
  const avgStep = (values[values.length - 1] - values[0]) / (values.length - 1);
  return { 
    type: FillPattern.LINEAR, 
    step: avgStep, 
    startValue: values[values.length - 1], 
    confidence: 0.5 
  };
}

/**
 * Detect date pattern.
 */
function detectDatePattern(values) {
  if (values.length < 2) {
    return { type: FillPattern.NONE, step: 0, startValue: values[0], confidence: 0 };
  }

  // Calculate differences in days
  const diffs = [];
  for (let i = 1; i < values.length; i++) {
    const diffMs = values[i].getTime() - values[i - 1].getTime();
    const diffDays = diffMs / (1000 * 60 * 60 * 24);
    diffs.push(Math.round(diffDays));
  }

  const allSameDiff = diffs.every(d => d === diffs[0]);
  if (allSameDiff) {
    return { 
      type: FillPattern.DATE, 
      step: diffs[0], // days
      startValue: values[values.length - 1], 
      confidence: 0.95 
    };
  }

  // Check for month increments (approximate)
  const monthDiffs = [];
  for (let i = 1; i < values.length; i++) {
    const d1 = values[i];
    const d0 = values[i - 1];
    const months = (d1.getFullYear() - d0.getFullYear()) * 12 + (d1.getMonth() - d0.getMonth());
    monthDiffs.push(months);
  }

  const allSameMonthDiff = monthDiffs.every(d => d === monthDiffs[0]);
  if (allSameMonthDiff) {
    return { 
      type: FillPattern.DATE, 
      step: monthDiffs[0], // months (negative means we'll handle specially)
      startValue: values[values.length - 1], 
      confidence: 0.9,
      stepUnit: 'month'
    };
  }

  // Default to daily increment
  return { 
    type: FillPattern.DATE, 
    step: 1, 
    startValue: values[values.length - 1], 
    confidence: 0.4 
  };
}

/**
 * Detect string patterns (months, weekdays, etc.).
 */
function detectStringPattern(values) {
  const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const monthNamesShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const weekdayNames = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const weekdayNamesShort = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

  const lowerValues = values.map(v => String(v).toLowerCase().trim());

  // Check month pattern
  const monthIndices = lowerValues.map(v => monthNames.indexOf(v.slice(0, 3)));
  if (monthIndices.every(idx => idx >= 0)) {
    const diffs = [];
    for (let i = 1; i < monthIndices.length; i++) {
      let diff = monthIndices[i] - monthIndices[i - 1];
      if (diff < -6) diff += 12; // Handle wrap-around (Dec -> Jan)
      if (diff > 6) diff -= 12;
      diffs.push(diff);
    }
    if (diffs.every(d => d === diffs[0])) {
      return { 
        type: FillPattern.DATE, 
        step: diffs[0], 
        startValue: values[values.length - 1], 
        confidence: 0.9,
        stepUnit: 'month',
        patternType: 'month-name'
      };
    }
  }

  // Check weekday pattern
  const weekdayIndices = lowerValues.map(v => weekdayNames.indexOf(v.slice(0, 3)));
  if (weekdayIndices.every(idx => idx >= 0)) {
    const diffs = [];
    for (let i = 1; i < weekdayIndices.length; i++) {
      let diff = weekdayIndices[i] - weekdayIndices[i - 1];
      if (diff < -3) diff += 7;
      if (diff > 3) diff -= 7;
      diffs.push(diff);
    }
    if (diffs.every(d => d === diffs[0])) {
      return { 
        type: FillPattern.DATE, 
        step: diffs[0], 
        startValue: values[values.length - 1], 
        confidence: 0.9,
        stepUnit: 'day',
        patternType: 'weekday-name'
      };
    }
  }

  // Check for numbered sequences (Item 1, Item 2, etc.)
  const numberedMatch = values[0].match(/^(.+?)(\d+)$/);
  if (numberedMatch && values.length >= 2) {
    const prefix = numberedMatch[1];
    const startNum = parseInt(numberedMatch[2], 10);
    let allMatch = true;
    const nums = [startNum];
    
    for (let i = 1; i < values.length; i++) {
      const m = String(values[i]).match(/^(.+?)(\d+)$/);
      if (!m || m[1] !== prefix) {
        allMatch = false;
        break;
      }
      nums.push(parseInt(m[2], 10));
    }
    
    if (allMatch) {
      const diffs = [];
      for (let i = 1; i < nums.length; i++) {
        diffs.push(nums[i] - nums[i - 1]);
      }
      if (diffs.every(d => d === diffs[0])) {
        return { 
          type: FillPattern.LINEAR, 
          step: diffs[0], 
          startValue: values[values.length - 1], 
          confidence: 0.85,
          patternType: 'numbered',
          prefix: prefix
        };
      }
    }
  }

  return { type: FillPattern.NONE, step: 0, startValue: values[0], confidence: 0 };
}

/**
 * Generate the next value(s) in a pattern.
 * @param {Object} pattern - Pattern info from detectPattern
 * @param {number} count - Number of values to generate
 * @returns {Array} Generated values
 */
export function generatePatternValues(pattern, count) {
  const results = [];
  let currentValue = pattern.startValue;

  for (let i = 0; i < count; i++) {
    switch (pattern.type) {
      case FillPattern.LINEAR:
        if (typeof currentValue === 'number') {
          currentValue = currentValue + pattern.step;
        } else if (pattern.patternType === 'numbered' && pattern.prefix) {
          // Extract number from string like "Item 3"
          const match = String(currentValue).match(/(\d+)$/);
          if (match) {
            const num = parseInt(match[1], 10) + pattern.step;
            currentValue = pattern.prefix + num;
          } else {
            currentValue = currentValue + pattern.step;
          }
        } else {
          currentValue = currentValue + pattern.step;
        }
        break;

      case FillPattern.GROWTH:
        if (typeof currentValue === 'number') {
          currentValue = currentValue * pattern.step;
        }
        break;

      case FillPattern.DATE:
        if (currentValue instanceof Date) {
          if (pattern.stepUnit === 'month') {
            currentValue = addMonths(currentValue, pattern.step);
          } else {
            currentValue = addDays(currentValue, pattern.step);
          }
        } else if (pattern.patternType === 'month-name') {
          // Handle month name strings
          const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          const currentMonth = monthNames.indexOf(String(currentValue).slice(0, 3));
          if (currentMonth >= 0) {
            let nextMonth = (currentMonth + pattern.step) % 12;
            if (nextMonth < 0) nextMonth += 12;
            currentValue = monthNames[nextMonth];
          }
        } else if (pattern.patternType === 'weekday-name') {
          const weekdayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
          const currentDay = weekdayNames.indexOf(String(currentValue).slice(0, 3));
          if (currentDay >= 0) {
            let nextDay = (currentDay + pattern.step) % 7;
            if (nextDay < 0) nextDay += 7;
            currentValue = weekdayNames[nextDay];
          }
        }
        break;

      default:
        // For custom/unknown patterns, repeat the last value
        break;
    }
    results.push(currentValue);
  }

  return results;
}

/**
 * Add days to a date.
 */
function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/**
 * Add months to a date.
 */
function addMonths(date, months) {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

/**
 * Fill down a range of cells based on the source pattern.
 * @param {Workbook} workbook - The workbook
 * @param {string} sheetId - Target sheet ID
 * @param {number} startRow - Start row of source range
 * @param {number} startCol - Start column of source range
 * @param {number} endRow - End row of source range
 * @param {number} endCol - End column of source range
 * @param {number} targetEndRow - Target end row (how far to fill)
 * @param {Object} commandClasses - Command classes for undo/redo
 * @returns {CommandBatch|null} Batch command for undo/redo
 */
export function fillDown(workbook, sheetId, startRow, startCol, endRow, endCol, targetEndRow, commandClasses = {}) {
  const { SetValueCommand, SetFormulaCommand, CommandBatch } = commandClasses;
  
  const sheet = workbook.getSheet(sheetId);
  if (!sheet) throw new Error(`Sheet not found: ${sheetId}`);

  const sourceRowCount = endRow - startRow + 1;
  const targetRowCount = targetEndRow - startRow + 1;
  
  if (targetRowCount <= sourceRowCount) return null; // Nothing to fill

  const fillRowCount = targetRowCount - sourceRowCount;
  const commands = [];

  // For each column in the range
  for (let col = startCol; col <= endCol; col++) {
    // Collect source cells
    const sourceCells = [];
    for (let row = startRow; row <= endRow; row++) {
      const cell = sheet.getCell(row, col);
      sourceCells.push(cell);
    }

    // Check if all source cells have formulas
    const allFormulas = sourceCells.every(cell => cell && cell.formula);
    
    if (allFormulas) {
      // For formulas, adjust each formula's references by row offset
      for (let i = 0; i < fillRowCount; i++) {
        const targetRow = endRow + 1 + i;
        const rowOffset = targetRow - startRow;
        
        // Use the formula from the corresponding source row (cycling if needed)
        const sourceRowIndex = i % sourceCells.length;
        const sourceCell = sourceCells[sourceRowIndex];
        
        if (sourceCell && sourceCell.formula) {
          const adjustedFormula = adjustFormulaForFill(sourceCell.formula, rowOffset, 0);
          
          if (SetFormulaCommand) {
            commands.push(new SetFormulaCommand(workbook, sheetId, targetRow, col, adjustedFormula));
          } else {
            sheet.setFormula(targetRow, col, adjustedFormula);
          }
        }
      }
    } else {
      // For values, detect pattern and generate
      const sourceValues = sourceCells.map(cell => cell ? (cell.formula ?? cell.value) : undefined);
      const pattern = detectPattern(sourceValues);
      const fillValues = generatePatternValues(pattern, fillRowCount);

      for (let i = 0; i < fillRowCount; i++) {
        const targetRow = endRow + 1 + i;
        const value = fillValues[i];

        if (value === undefined) continue;

        if (typeof value === 'string' && value.startsWith('=')) {
          const rowOffset = targetRow - startRow;
          const adjustedFormula = adjustFormulaForFill(value, rowOffset, 0);
          
          if (SetFormulaCommand) {
            commands.push(new SetFormulaCommand(workbook, sheetId, targetRow, col, adjustedFormula));
          } else {
            sheet.setFormula(targetRow, col, adjustedFormula);
          }
        } else {
          if (SetValueCommand) {
            commands.push(new SetValueCommand(workbook, sheetId, targetRow, col, value));
          } else {
            sheet.setCell(targetRow, col, value);
          }
        }
      }
    }
  }

  if (CommandBatch && commands.length > 0) {
    return new CommandBatch(commands, `Fill down ${fillRowCount} rows x ${endCol - startCol + 1} cols`);
  }

  workbook.updatedAt = new Date();
  return null;
}

/**
 * Adjust formula references for fill-down (row offset only).
 */
function adjustFormulaForFill(formula, rowOffset, colOffset) {
  if (!formula || !formula.startsWith('=')) return formula;
  
  const expr = formula.slice(1);
  const refPattern = /'?[^'!\s]+'?!\$?[A-Za-z]+\$?\d+|\$?[A-Za-z]+\$?\d+/g;
  
  return '=' + expr.replace(refPattern, (match) => {
    return adjustReferenceForFill(match, rowOffset, colOffset);
  });
}

/**
 * Adjust a single reference for fill operation.
 */
function adjustReferenceForFill(ref, rowOffset, colOffset) {
  const parsed = Sheet.parseSingleReference(ref);
  if (!parsed) return ref;

  let { sheet, row, col, rowAbsolute, colAbsolute } = parsed;

  if (!rowAbsolute) {
    row += rowOffset;
  }
  if (!colAbsolute) {
    col += colOffset;
  }

  let result = '';
  if (sheet) {
    result += `'${sheet}'!`;
  }
  if (colAbsolute) result += '$';
  
  let colNum = col + 1;
  let letters = '';
  while (colNum > 0) {
    const rem = (colNum - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    colNum = Math.floor((colNum - 1) / 26);
  }
  result += letters;

  if (rowAbsolute) result += '$';
  result += (row + 1).toString();

  return result;
}

/**
 * Fill right (horizontal fill) - similar to fillDown but across columns.
 */
export function fillRight(workbook, sheetId, startRow, startCol, endRow, endCol, targetEndCol, commandClasses = {}) {
  const { SetValueCommand, SetFormulaCommand, CommandBatch } = commandClasses;
  
  const sheet = workbook.getSheet(sheetId);
  if (!sheet) throw new Error(`Sheet not found: ${sheetId}`);

  const sourceColCount = endCol - startCol + 1;
  const targetColCount = targetEndCol - startCol + 1;
  
  if (targetColCount <= sourceColCount) return null;

  const fillColCount = targetColCount - sourceColCount;
  const commands = [];

  for (let row = startRow; row <= endRow; row++) {
    const sourceValues = [];
    for (let col = startCol; col <= endCol; col++) {
      const cell = sheet.getCell(row, col);
      sourceValues.push(cell ? (cell.formula ?? cell.value) : undefined);
    }

    const pattern = detectPattern(sourceValues);
    const fillValues = generatePatternValues(pattern, fillColCount);

    for (let i = 0; i < fillColCount; i++) {
      const targetCol = endCol + 1 + i;
      const value = fillValues[i];

      if (value === undefined) continue;

      if (typeof value === 'string' && value.startsWith('=')) {
        const colOffset = targetCol - startCol;
        const adjustedFormula = adjustFormulaForFill(value, 0, colOffset);
        
        if (SetFormulaCommand) {
          commands.push(new SetFormulaCommand(workbook, sheetId, row, targetCol, adjustedFormula));
        } else {
          sheet.setFormula(row, targetCol, adjustedFormula);
        }
      } else {
        if (SetValueCommand) {
          commands.push(new SetValueCommand(workbook, sheetId, row, targetCol, value));
        } else {
          sheet.setCell(row, targetCol, value);
        }
      }
    }
  }

  if (CommandBatch && commands.length > 0) {
    return new CommandBatch(commands, `Fill right ${fillColCount} cols x ${endRow - startRow + 1} rows`);
  }

  workbook.updatedAt = new Date();
  return null;
}

/**
 * Auto-fill: detect direction and fill accordingly.
 */
export function autoFill(workbook, sheetId, startRow, startCol, endRow, endCol, targetRow, targetCol, commandClasses = {}) {
  const rowDiff = targetRow - endRow;
  const colDiff = targetCol - endCol;

  if (rowDiff > 0 && colDiff === 0) {
    return fillDown(workbook, sheetId, startRow, startCol, endRow, endCol, targetRow, commandClasses);
  } else if (colDiff > 0 && rowDiff === 0) {
    return fillRight(workbook, sheetId, startRow, startCol, endRow, endCol, targetCol, commandClasses);
  } else if (rowDiff > 0 && colDiff > 0) {
    // Both directions - fill down first, then right
    const downBatch = fillDown(workbook, sheetId, startRow, startCol, endRow, endCol, targetRow, commandClasses);
    const rightBatch = fillRight(workbook, sheetId, startRow, startCol, targetRow, endCol, targetCol, commandClasses);
    
    if (downBatch && rightBatch && commandClasses.CommandBatch) {
      return new commandClasses.CommandBatch([...downBatch.commands, ...rightBatch.commands], 'Auto-fill down and right');
    }
    return downBatch || rightBatch;
  }

  return null;
}