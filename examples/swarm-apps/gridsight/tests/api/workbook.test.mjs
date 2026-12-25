import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkbookHandlers, registerWorkbookRoutes } from '../../src/api/workbook.mjs';
import * as workbooks from '../../src/api/workbooks.mjs';

test('workbook compatibility module re-exports the real workbook API', () => {
  assert.equal(createWorkbookHandlers, workbooks.createWorkbookHandlers);
  assert.equal(registerWorkbookRoutes, workbooks.registerWorkbookRoutes);
});
