// Unit tests for GridSight cell comments UI (US0094).
// Tests comment panel rendering, event handlers, and API calls using JSDOM.

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext } from 'node:vm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Create a JSDOM environment
const dom = new JSDOM(`<!DOCTYPE html><html><body></body></html>`, {
  url: 'http://localhost',
  pretendToBeVisual: true,
  resources: 'usable',
});

global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.Element = dom.window.Element;
global.Node = dom.window.Node;
global.Event = dom.window.Event;
global.CustomEvent = dom.window.CustomEvent;
global.HTMLTextAreaElement = dom.window.HTMLTextAreaElement;
global.HTMLElement.prototype.scrollIntoView = () => {};
global.HTMLElement.prototype.focus = () => {};
global.HTMLTextAreaElement.prototype.focus = () => {};

// Create a context with the JSDOM globals
const context = createContext(global);

// Helper to load ES module source by stripping exports and evaluating in context
function loadModule(modulePath, exportNames) {
  const source = fs.readFileSync(modulePath, 'utf-8');
  // Strip export keywords from declarations
  const strippedSource = source
    .replace(/^export\s+(const|let|var|function|class)\s+/gm, '$1 ')
    .replace(/^export\s+\{/gm, '{')
    .replace(/export\s+default\s+/gm, '');
  
  const wrappedSource = `
${strippedSource}
const __exports = {
  ${exportNames.join(',\n  ')}
};
__exports;
`;
  
  const result = runInContext(wrappedSource, context, { filename: path.basename(modulePath) });
  return result;
}

// Load grid-comments module
const gridCommentsExports = loadModule(
  path.resolve(__dirname, '../public/js/grid-comments.mjs'),
  [
    'CommentPanel',
    'addCommentIndicator',
    'removeCommentIndicator',
    'updateCellCommentIndicator',
    'initCommentIndicators',
    'createCommentPanel',
    'CSS_CLASSES',
    'COMMENT_INDICATOR_COLOR',
    'COMMENT_INDICATOR_SIZE',
    'COMMENT_PANEL_WIDTH',
    'POLLING_INTERVAL_MS',
  ]
);

const {
  CommentPanel,
  addCommentIndicator,
  removeCommentIndicator,
  updateCellCommentIndicator,
  initCommentIndicators,
  createCommentPanel,
  CSS_CLASSES,
  COMMENT_INDICATOR_COLOR,
  COMMENT_INDICATOR_SIZE,
  COMMENT_PANEL_WIDTH,
  POLLING_INTERVAL_MS,
} = gridCommentsExports;

// Mock fetch globally
global.fetch = async (url, options = {}) => {
  const mockResponses = global.__MOCK_FETCH_RESPONSES__ || new Map();
  const key = `${options.method || 'GET'} ${url}`;
  
  if (mockResponses.has(key)) {
    const response = mockResponses.get(key);
    return {
      ok: response.ok,
      status: response.status,
      json: async () => response.data,
      text: async () => JSON.stringify(response.data),
    };
  }
  
  // Default responses for common endpoints
  if (url.includes('/api/workbooks/') && url.includes('/comments') && !url.includes('/comments/')) {
    if (options.method === 'POST') {
      return {
        ok: true,
        status: 201,
        json: async () => ({
          id: 'new-comment-id',
          workbook_id: 'wb-1',
          sheet_name: 'Sheet1',
          cell_ref: 'A1',
          user_id: 1,
          content: JSON.parse(options.body).content,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          deleted_at: null,
        }),
      };
    }
    // GET comments
    return {
      ok: true,
      status: 200,
      json: async () => global.__MOCK_COMMENTS__ || [],
    };
  }
  
  if (url.includes('/comments/') && options.method === 'PUT') {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: url.split('/').pop(),
        workbook_id: 'wb-1',
        sheet_name: 'Sheet1',
        cell_ref: 'A1',
        user_id: 1,
        content: JSON.parse(options.body).content,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        deleted_at: null,
      }),
    };
  }
  
  if (url.includes('/comments/') && options.method === 'DELETE') {
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    };
  }
  
  return {
    ok: false,
    status: 404,
    json: async () => ({ message: 'Not found' }),
  };
};

describe('grid-comments module', () => {
  let container;
  let gridEl;
  let panel;

  beforeEach(() => {
    // Reset DOM
    document.body.innerHTML = '';
    
    // Create grid container
    container = document.createElement('div');
    container.id = 'grid-container';
    document.body.appendChild(container);
    
    // Create a simple grid table
    gridEl = document.createElement('table');
    gridEl.className = 'spreadsheet-table';
    gridEl.innerHTML = `
      <thead>
        <tr><th></th><th>A</th><th>B</th><th>C</th></tr>
      </thead>
      <tbody>
        <tr><th>1</th><td data-cell="A1" contenteditable="true"></td><td data-cell="B1" contenteditable="true"></td><td data-cell="C1" contenteditable="true"></td></tr>
        <tr><th>2</th><td data-cell="A2" contenteditable="true"></td><td data-cell="B2" contenteditable="true"></td><td data-cell="C2" contenteditable="true"></td></tr>
      </tbody>
    `;
    container.appendChild(gridEl);
    
    // Reset mock data
    global.__MOCK_COMMENTS__ = [];
    global.__MOCK_FETCH_RESPONSES__ = new Map();
  });

  after(() => {
    if (panel) {
      panel.destroy();
    }
  });

  describe('Constants', () => {
    test('exports correct CSS class names', () => {
      assert.equal(CSS_CLASSES.COMMENT_INDICATOR, 'cell-comment-indicator');
      assert.equal(CSS_CLASSES.COMMENT_PANEL, 'comment-panel');
      assert.equal(CSS_CLASSES.COMMENT_THREAD, 'comment-thread');
      assert.equal(CSS_CLASSES.COMMENT_ITEM, 'comment-item');
    });

    test('exports correct indicator style constants', () => {
      assert.equal(COMMENT_INDICATOR_COLOR, '#ff0000');
      assert.equal(COMMENT_INDICATOR_SIZE, 12);
    });

    test('exports correct panel width', () => {
      assert.equal(COMMENT_PANEL_WIDTH, 360);
    });

    test('exports correct polling interval', () => {
      assert.equal(POLLING_INTERVAL_MS, 30000);
    });
  });

  describe('Comment Indicator Functions', () => {
    test('addCommentIndicator adds red triangle to cell', () => {
      const cellEl = gridEl.querySelector('td[data-cell="A1"]');
      addCommentIndicator(cellEl, true);
      
      const indicator = cellEl.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      assert.ok(indicator, 'Indicator element should exist');
      assert.equal(indicator.style.borderBottomColor, 'rgb(255, 0, 0)');
      assert.equal(indicator.style.borderLeftWidth, '12px');
      assert.equal(indicator.style.borderBottomWidth, '12px');
    });

    test('addCommentIndicator does not add indicator when hasComments is false', () => {
      const cellEl = gridEl.querySelector('td[data-cell="A1"]');
      addCommentIndicator(cellEl, false);
      
      const indicator = cellEl.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      assert.equal(indicator, null, 'Indicator should not exist');
    });

    test('removeCommentIndicator removes existing indicator', () => {
      const cellEl = gridEl.querySelector('td[data-cell="A1"]');
      addCommentIndicator(cellEl, true);
      removeCommentIndicator(cellEl);
      
      const indicator = cellEl.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      assert.equal(indicator, null, 'Indicator should be removed');
    });

    test('updateCellCommentIndicator adds indicator when comments exist', () => {
      const cellEl = gridEl.querySelector('td[data-cell="A1"]');
      updateCellCommentIndicator(cellEl, [{ id: '1', content: 'Test' }]);
      
      const indicator = cellEl.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      assert.ok(indicator, 'Indicator should exist for cell with comments');
    });

    test('updateCellCommentIndicator removes indicator when no comments', () => {
      const cellEl = gridEl.querySelector('td[data-cell="A1"]');
      addCommentIndicator(cellEl, true);
      updateCellCommentIndicator(cellEl, []);
      
      const indicator = cellEl.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      assert.equal(indicator, null, 'Indicator should be removed when no comments');
    });

    test('initCommentIndicators initializes indicators for all cells', () => {
      const commentsByCell = {
        'A1': [{ id: '1', content: 'Comment on A1' }],
        'B1': [],
        'C1': [{ id: '2', content: 'Comment on C1' }],
      };
      
      initCommentIndicators(gridEl, commentsByCell);
      
      const a1Indicator = gridEl.querySelector('td[data-cell="A1"]').querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      const b1Indicator = gridEl.querySelector('td[data-cell="B1"]').querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      const c1Indicator = gridEl.querySelector('td[data-cell="C1"]').querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      
      assert.ok(a1Indicator, 'A1 should have indicator');
      assert.equal(b1Indicator, null, 'B1 should not have indicator');
      assert.ok(c1Indicator, 'C1 should have indicator');
    });
  });

  describe('CommentPanel', () => {
    beforeEach(() => {
      panel = new CommentPanel({
        workbookId: 'wb-1',
        sheetName: 'Sheet1',
        fetchFn: global.fetch,
      });
      panel.init();
    });

    afterEach(() => {
      if (panel) {
        panel.destroy();
        panel = null;
      }
    });

    test('creates panel and overlay elements on init', () => {
      assert.ok(panel.panel, 'Panel element should exist');
      assert.ok(panel.overlay, 'Overlay element should exist');
      assert.ok(document.body.contains(panel.panel), 'Panel should be in DOM');
      assert.ok(document.body.contains(panel.overlay), 'Overlay should be in DOM');
    });

    test('panel is hidden by default', () => {
      assert.equal(panel.panel.style.display, 'none');
      assert.equal(panel.overlay.style.display, 'none');
      assert.equal(panel.isOpen, false);
    });

    test('open() shows panel and overlay', async () => {
      global.__MOCK_COMMENTS__ = [
        { id: '1', user_id: 1, content: 'Test comment', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      ];
      
      await panel.open('A1');
      
      assert.equal(panel.isOpen, true);
      assert.equal(panel.currentCell, 'A1');
      assert.equal(panel.panel.style.display, 'flex');
      assert.equal(panel.overlay.style.display, 'block');
      assert.equal(document.body.style.overflow, 'hidden');
    });

    test('open() loads comments from API', async () => {
      global.__MOCK_COMMENTS__ = [
        { id: '1', user_id: 1, content: 'First comment', created_at: '2024-01-01T10:00:00.000Z', updated_at: '2024-01-01T10:00:00.000Z' },
        { id: '2', user_id: 2, content: 'Second comment', created_at: '2024-01-01T11:00:00.000Z', updated_at: '2024-01-01T11:00:00.000Z' },
      ];
      
      await panel.open('A1');
      
      const thread = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);
      const commentItems = thread.querySelectorAll(`.${CSS_CLASSES.COMMENT_ITEM}`);
      
      assert.equal(commentItems.length, 2);
      assert.ok(thread.textContent.includes('First comment'));
      assert.ok(thread.textContent.includes('Second comment'));
    });

    test('close() hides panel and overlay', async () => {
      await panel.open('A1');
      panel.close();
      
      assert.equal(panel.isOpen, false);
      assert.equal(panel.currentCell, null);
      assert.equal(panel.panel.style.display, 'none');
      assert.equal(panel.overlay.style.display, 'none');
      assert.equal(document.body.style.overflow, '');
    });

    test('close() stops polling', async () => {
      await panel.open('A1');
      assert.ok(panel.pollingTimer, 'Polling timer should be running');
      
      panel.close();
      
      assert.equal(panel.pollingTimer, null, 'Polling timer should be stopped');
    });

    test('ESC key closes panel', async () => {
      await panel.open('A1');
      assert.equal(panel.isOpen, true);
      
      const escEvent = new dom.window.KeyboardEvent('keydown', { key: 'Escape' });
      document.dispatchEvent(escEvent);
      
      assert.equal(panel.isOpen, false);
    });

    test('overlay click closes panel', async () => {
      await panel.open('A1');
      assert.equal(panel.isOpen, true);
      
      panel.overlay.click();
      
      assert.equal(panel.isOpen, false);
    });

    test('close button closes panel', async () => {
      await panel.open('A1');
      assert.equal(panel.isOpen, true);
      
      const closeBtn = panel.panel.querySelector('.comment-panel-close');
      closeBtn.click();
      
      assert.equal(panel.isOpen, false);
    });

    test('setCurrentUserId sets user ID for authorization', () => {
      panel.setCurrentUserId(42);
      assert.equal(panel.currentUserId, 42);
    });

    test('renderComments shows empty state when no comments', async () => {
      global.__MOCK_COMMENTS__ = [];
      await panel.open('A1');
      
      const thread = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);
      assert.ok(thread.textContent.includes('No comments yet'));
    });

    test('renderComments shows comment with author and timestamp', async () => {
      global.__MOCK_COMMENTS__ = [
        { id: '1', user_id: 1, content: 'Test comment', created_at: '2024-01-01T10:00:00.000Z', updated_at: '2024-01-01T10:00:00.000Z' },
      ];
      
      await panel.open('A1');
      
      const thread = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);
      const commentItem = thread.querySelector(`.${CSS_CLASSES.COMMENT_ITEM}`);
      
      assert.ok(commentItem);
      assert.ok(commentItem.textContent.includes('User 1'));
      assert.ok(commentItem.textContent.includes('Test comment'));
    });

    test('own comment shows edit and delete buttons', async () => {
      global.__MOCK_COMMENTS__ = [
        { id: '1', user_id: 1, content: 'My comment', created_at: '2024-01-01T10:00:00.000Z', updated_at: '2024-01-01T10:00:00.000Z' },
      ];
      
      panel.setCurrentUserId(1);
      await panel.open('A1');
      
      const thread = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);
      const commentItem = thread.querySelector(`.${CSS_CLASSES.COMMENT_ITEM}`);
      
      const editBtn = commentItem.querySelector(`.${CSS_CLASSES.COMMENT_EDIT_BTN}`);
      const deleteBtn = commentItem.querySelector(`.${CSS_CLASSES.COMMENT_DELETE_BTN}`);
      
      assert.ok(editBtn, 'Edit button should exist for own comment');
      assert.ok(deleteBtn, 'Delete button should exist for own comment');
    });

    test('other user comment does not show edit/delete buttons', async () => {
      global.__MOCK_COMMENTS__ = [
        { id: '1', user_id: 2, content: 'Other user comment', created_at: '2024-01-01T10:00:00.000Z', updated_at: '2024-01-01T11:00:00.000Z' },
      ];
      
      panel.setCurrentUserId(1);
      await panel.open('A1');
      
      const thread = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);
      const commentItem = thread.querySelector(`.${CSS_CLASSES.COMMENT_THREAD} .${CSS_CLASSES.COMMENT_ITEM}`);
      
      const editBtn = commentItem.querySelector(`.${CSS_CLASSES.COMMENT_EDIT_BTN}`);
      const deleteBtn = commentItem.querySelector(`.${CSS_CLASSES.COMMENT_DELETE_BTN}`);
      
      assert.equal(editBtn, null, 'Edit button should not exist for other user comment');
      assert.equal(deleteBtn, null, 'Delete button should not exist for other user comment');
    });

    test('handleReply adds new comment via POST', async () => {
      global.__MOCK_COMMENTS__ = [];
      await panel.open('A1');
      
      const replyInput = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_REPLY_INPUT}`);
      const replySubmit = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_REPLY_SUBMIT}`);
      
      replyInput.value = 'New reply';
      replySubmit.click();
      
      // Wait for async operation
      await new Promise(resolve => setTimeout(resolve, 10));
      
      assert.equal(panel.comments.length, 1);
      assert.equal(panel.comments[0].content, 'New reply');
    });

    test('handleReply does nothing with empty content', async () => {
      global.__MOCK_COMMENTS__ = [];
      await panel.open('A1');
      
      const replyInput = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_REPLY_INPUT}`);
      const replySubmit = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_REPLY_SUBMIT}`);
      
      replyInput.value = '   ';
      replySubmit.click();
      
      await new Promise(resolve => setTimeout(resolve, 10));
      
      assert.equal(panel.comments.length, 0);
    });

    test('handleEdit updates comment via PUT', async () => {
      global.__MOCK_COMMENTS__ = [
        { id: 'comment-1', user_id: 1, content: 'Original', created_at: '2024-01-01T10:00:00.000Z', updated_at: '2024-01-01T10:00:00.000Z' },
      ];
      
      panel.setCurrentUserId(1);
      await panel.open('A1');
      
      // Click edit button
      const thread = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);
      const editBtn = thread.querySelector(`.${CSS_CLASSES.COMMENT_EDIT_BTN}`);
      editBtn.click();
      
      // Find the textarea in the edit form
      const commentItem = thread.querySelector(`.${CSS_CLASSES.COMMENT_ITEM}`);
      const textarea = commentItem.querySelector('textarea');
      const saveBtn = commentItem.querySelector(`.${CSS_CLASSES.COMMENT_SAVE_BTN}`);
      
      textarea.value = 'Updated content';
      saveBtn.click();
      
      await new Promise(resolve => setTimeout(resolve, 10));
      
      assert.equal(panel.comments[0].content, 'Updated content');
    });

    test('handleDelete removes comment via DELETE', async () => {
      global.__MOCK_COMMENTS__ = [
        { id: 'comment-1', user_id: 1, content: 'To delete', created_at: '2024-01-01T10:00:00.000Z', updated_at: '2024-01-01T10:00:00.000Z' },
      ];
      
      panel.setCurrentUserId(1);
      await panel.open('A1');
      
      // Mock confirm
      global.confirm = () => true;
      
      const thread = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);
      const deleteBtn = thread.querySelector(`.${CSS_CLASSES.COMMENT_DELETE_BTN}`);
      deleteBtn.click();
      
      await new Promise(resolve => setTimeout(resolve, 10));
      
      assert.equal(panel.comments.length, 0);
    });

    test('handleDelete does nothing when cancelled', async () => {
      global.__MOCK_COMMENTS__ = [
        { id: 'comment-1', user_id: 1, content: 'To delete', created_at: '2024-01-01T10:00:00.000Z', updated_at: '2024-01-01T10:00:00.000Z' },
      ];
      
      panel.setCurrentUserId(1);
      await panel.open('A1');
      
      // Mock confirm to return false
      global.confirm = () => false;
      
      const thread = panel.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);
      const deleteBtn = thread.querySelector(`.${CSS_CLASSES.COMMENT_DELETE_BTN}`);
      deleteBtn.click();
      
      await new Promise(resolve => setTimeout(resolve, 10));
      
      assert.equal(panel.comments.length, 1);
    });

    test('startPolling sets interval', async () => {
      await panel.open('A1');
      
      assert.ok(panel.pollingTimer, 'Polling timer should be set');
    });

    test('stopPolling clears interval', async () => {
      await panel.open('A1');
      const timerId = panel.pollingTimer;
      
      panel.stopPolling();
      
      assert.equal(panel.pollingTimer, null);
    });

    test('destroy cleans up panel and overlay', async () => {
      await panel.open('A1');
      panel.destroy();
      
      assert.equal(document.body.contains(panel.panel), false);
      assert.equal(document.body.contains(panel.overlay), false);
      assert.equal(panel.pollingTimer, null);
    });

    test('escapeHtml prevents XSS', () => {
      const malicious = '<script>alert("xss")</script>';
      const escaped = panel.escapeHtml(malicious);
      
      assert.equal(escaped, '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    });
  });

  describe('createCommentPanel', () => {
    test('creates panel and attaches click handler to grid', () => {
      const panel = createCommentPanel({
        workbookId: 'wb-1',
        sheetName: 'Sheet1',
        gridEl,
        fetchFn: global.fetch,
      });
      
      assert.ok(panel instanceof CommentPanel);
      assert.ok(panel.panel);
      assert.ok(panel.overlay);
      
      panel.destroy();
    });

    test('clicking cell with indicator opens panel', async () => {
      const panel = createCommentPanel({
        workbookId: 'wb-1',
        sheetName: 'Sheet1',
        gridEl,
        fetchFn: global.fetch,
      });
      
      // Add indicator to A1
      const cellA1 = gridEl.querySelector('td[data-cell="A1"]');
      addCommentIndicator(cellA1, true);
      
      global.__MOCK_COMMENTS__ = [
        { id: '1', user_id: 1, content: 'Test', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      ];
      
      // Click the cell
      cellA1.click();
      
      await new Promise(resolve => setTimeout(resolve, 10));
      
      assert.equal(panel.isOpen, true);
      assert.equal(panel.currentCell, 'A1');
      
      panel.destroy();
    });

    test('clicking cell without indicator does not open panel', async () => {
      const panel = createCommentPanel({
        workbookId: 'wb-1',
        sheetName: 'Sheet1',
        gridEl,
        fetchFn: global.fetch,
      });
      
      // B1 has no indicator
      const cellB1 = gridEl.querySelector('td[data-cell="B1"]');
      cellB1.click();
      
      await new Promise(resolve => setTimeout(resolve, 10));
      
      assert.equal(panel.isOpen, false);
      
      panel.destroy();
    });
  });

  describe('Integration with grid-renderer', () => {
    // Load grid-renderer module (need to also handle its import from grid-comments)
    const gridRendererPath = path.resolve(__dirname, '../public/js/grid-renderer.mjs');
    const gridRendererSource = fs.readFileSync(gridRendererPath, 'utf-8');
    // Strip export keywords and also replace the import from grid-comments
    const strippedGridRendererSource = gridRendererSource
      .replace(/^export\s+(const|let|var|function|class)\s+/gm, '$1 ')
      .replace(/^export\s+\{/gm, '{')
      .replace(/export\s+default\s+/gm, '')
      .replace(/import\s+\{[^}]+\}\s+from\s+['"].*grid-comments.*['"];?/gm, '')
      .replace(/import\s+.*\s+from\s+['"].*grid-comments.*['"];?/gm, '');
    
    const wrappedGridRendererSource = `
${strippedGridRendererSource}
const __rendererExports = {
  renderGrid,
  renderCell,
  updateGridCommentIndicators,
  updateCellCommentIndicatorInGrid,
  colToLetter,
  letterToCol,
  parseCellRef,
  createGridRenderer,
};
__rendererExports;
`;
    
    const rendererExports = runInContext(wrappedGridRendererSource, context, { filename: 'grid-renderer.mjs' });
    
    const { renderGrid, renderCell, updateGridCommentIndicators, updateCellCommentIndicatorInGrid } = rendererExports;

    test('renderCell adds comment indicator when comments provided', () => {
      const cellEl = renderCell({
        cell: 'A1',
        value: 'Test value',
        comments: [{ id: '1', content: 'Comment' }],
      });
      
      const indicator = cellEl.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      assert.ok(indicator, 'Cell should have comment indicator');
    });

    test('renderCell does not add indicator when no comments', () => {
      const cellEl = renderCell({
        cell: 'A1',
        value: 'Test value',
        comments: [],
      });
      
      const indicator = cellEl.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      assert.equal(indicator, null, 'Cell should not have comment indicator');
    });

    test('renderGrid creates table with comment indicators', () => {
      const workbook = {
        sheets: [{
          name: 'Sheet1',
          data: [
            { cell: 'A1', value: 'Value 1' },
            { cell: 'B1', value: 'Value 2' },
          ],
        }],
        activeSheetIndex: 0,
      };
      
      const commentsByCell = {
        'A1': [{ id: '1', content: 'Comment on A1' }],
      };
      
      const table = renderGrid({
        sheets: workbook.sheets,
        activeSheetIndex: 0,
        rows: 2,
        cols: 3,
        commentsByCell,
      });
      
      const a1Cell = table.querySelector('td[data-cell="A1"]');
      const b1Cell = table.querySelector('td[data-cell="B1"]');
      
      const a1Indicator = a1Cell.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      const b1Indicator = b1Cell.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      
      assert.ok(a1Indicator, 'A1 should have indicator');
      assert.equal(b1Indicator, null, 'B1 should not have indicator');
    });

    test('updateGridCommentIndicators updates all cell indicators', () => {
      const workbook = {
        sheets: [{
          name: 'Sheet1',
          data: [
            { cell: 'A1', value: 'Value 1' },
            { cell: 'B1', value: 'Value 2' },
          ],
        }],
        activeSheetIndex: 0,
      };
      
      const table = renderGrid({
        sheets: workbook.sheets,
        activeSheetIndex: 0,
        rows: 2,
        cols: 3,
        commentsByCell: {},
      });
      
      // Initially no indicators
      assert.equal(table.querySelectorAll(`.${CSS_CLASSES.COMMENT_INDICATOR}`).length, 0);
      
      // Update with comments
      updateGridCommentIndicators(table, {
        'A1': [{ id: '1', content: 'Comment' }],
        'B1': [{ id: '2', content: 'Another comment' }],
      });
      
      const indicators = table.querySelectorAll(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      assert.equal(indicators.length, 2);
    });

    test('updateCellCommentIndicatorInGrid updates specific cell', () => {
      const workbook = {
        sheets: [{
          name: 'Sheet1',
          data: [
            { cell: 'A1', value: 'Value 1' },
          ],
        }],
        activeSheetIndex: 0,
      };
      
      const table = renderGrid({
        sheets: workbook.sheets,
        activeSheetIndex: 0,
        rows: 2,
        cols: 3,
        commentsByCell: {},
      });
      
      // Initially no indicator
      const a1Cell = table.querySelector('td[data-cell="A1"]');
      assert.equal(a1Cell.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`), null);
      
      // Update specific cell
      updateCellCommentIndicatorInGrid(table, 'A1', [{ id: '1', content: 'Comment' }]);
      
      const indicator = a1Cell.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
      assert.ok(indicator, 'A1 should now have indicator');
    });
  });
});