// PIVOT dynamic-array formula (US00216).
// Direct API: pivot({ sourceRange, rowFields, colFields, valueFields, ... }).
// Formula API: PIVOT(A1:D10, "Region", "", "Sales", "sum") or
// PIVOT(A1:D10, rows, columns, values, filters, sort, subtotals, grandTotals).

import { PivotTable } from '../sheets/pivot-table.mjs';

function list(value) {
  if (value === undefined || value === null || value === '') return [];
  return Array.isArray(value) ? value.flat(Infinity).filter((item) => item !== '') : [value];
}

function normalizeConfig(args) {
  const [first, rows, columns, values, aggregation, filters, sort, subtotals, grandTotals] = args;
  if (first && !Array.isArray(first) && typeof first === 'object' && first.sourceRange) return { ...first };
  let valueFields;
  let actualFilters = filters;
  let actualSort = sort;
  let actualSubtotals = subtotals;
  let actualGrandTotals = grandTotals;
  if (values && !Array.isArray(values) && typeof values === 'object') {
    valueFields = list(values);
  } else if (Array.isArray(values) && values.some((value) => value && typeof value === 'object')) {
    valueFields = values;
  } else {
    valueFields = list(values).map((field) => ({ field, agg: aggregation || 'sum' }));
    // Object form: PIVOT(range, rows, cols, [{field,agg}], filters, sort, ...)
    if (aggregation && typeof aggregation === 'object') {
      actualFilters = aggregation;
      actualSort = filters;
      actualSubtotals = sort;
      actualGrandTotals = subtotals;
    }
  }
  return {
    sourceRange: first,
    rowFields: list(rows),
    colFields: list(columns),
    valueFields,
    filters: list(actualFilters),
    sort: list(actualSort),
    subtotals: actualSubtotals,
    grandTotals: actualGrandTotals,
  };
}

/** Return the pivot matrix; the evaluator automatically spills matrix results. */
export function pivot(...args) {
  return new PivotTable(normalizeConfig(args)).compute();
}

/** Register PIVOT with an existing FunctionRegistry. */
export function registerPivotFunctions(registry) {
  registry.register('PIVOT', (args) => pivot(...args));
}

export default registerPivotFunctions;
