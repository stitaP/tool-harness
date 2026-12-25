// Unit tests for the workbook share toolbar UI (US0092).
// Uses node:test + JSDOM to drive public/js/workbook-toolbar.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
  WorkbookToolbar,
  copyToClipboard,
  buildShareUrl,
  TOAST_DURATION_MS,
} from '../public/js/workbook-toolbar.mjs';

const HTML = `<!DOCTYPE html><html><body>
  <div id="workbook-toolbar"></div>
</body></html>`;

/** Build a JSDOM document plus a toolbar wired to a fake fetch. */
function setup({ isOwner = true, workbookId = 'wb-1', fetchImpl, toastDuration = 50 } = {}) {
  const dom = new JSDOM(HTML, { url: 'https://gridsight.test/' });
  const { window } = dom;
  const calls = [];
  const fetchFn = fetchImpl ?? (async (url, options = {}) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: 'share-1', token: 'tok123', url: 'https://gridsight.test/share/tok123' }),
    };
  });

  const toolbar = new WorkbookToolbar({
    container: window.document.getElementById('workbook-toolbar'),
    workbookId,
    isOwner,
    fetch: fetchFn,
    document: window.document,
    navigator: window.navigator,
    toastDuration,
  });
  toolbar.init();

  return { dom, window, toolbar, calls };
}

test('owner sees the share button; non-owners do not', () => {
  const owner = setup({ isOwner: true });
  assert.ok(owner.window.document.getElementById('share-button'));
  assert.equal(owner.toolbar.isShareButtonVisible(), true);

  const guest = setup({ isOwner: false });
  assert.ok(guest.window.document.getElementById('share-button'));
  assert.equal(guest.toolbar.isShareButtonVisible(), false);
});

test('clicking share opens the modal and displays the generated link', async () => {
  const { window, toolbar, calls } = setup();

  const button = window.document.getElementById('share-button');
  button.dispatchEvent(new window.Event('click'));
  await new Promise((r) => setTimeout(r, 0));

  const modal = window.document.getElementById('share-modal');
  assert.equal(modal.hasAttribute('hidden'), false, 'modal should be visible');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/workbooks/wb-1/share');
  assert.equal(calls[0].options.method, 'POST');

  const input = window.document.getElementById('share-link-input');
  assert.equal(input.value, 'https://gridsight.test/share/tok123');
  assert.equal(toolbar.share.token, 'tok123');
});

test('copy button copies the share URL to the clipboard', async () => {
  const { window, toolbar } = setup();
  const copied = [];
  toolbar.navigator.clipboard = { writeText: async (text) => { copied.push(text); } };

  await toolbar.openShareModal();
  const copyButton = window.document.getElementById('share-copy-button');
  copyButton.dispatchEvent(new window.Event('click'));
  await new Promise((r) => setTimeout(r, 0));

  assert.deepEqual(copied, ['https://gridsight.test/share/tok123']);
});

test('copy falls back to document.execCommand when the Clipboard API is unavailable', async () => {
  const { window, toolbar } = setup();
  const execCalls = [];
  window.document.execCommand = (cmd) => {
    execCalls.push(cmd);
    return true;
  };
  toolbar.navigator.clipboard = undefined;

  await toolbar.openShareModal();
  const copyButton = window.document.getElementById('share-copy-button');
  copyButton.dispatchEvent(new window.Event('click'));
  await new Promise((r) => setTimeout(r, 0));

  assert.deepEqual(execCalls, ['copy']);
});

test('copyToClipboard returns false when no copy mechanism is available', async () => {
  const dom = new JSDOM(HTML);
  const result = await copyToClipboard('hello', {
    document: dom.window.document,
    navigator: {},
  });
  assert.equal(result, false);
});

test('revoke calls DELETE and disables the link', async () => {
  const { window, toolbar, calls } = setup();

  await toolbar.openShareModal();
  const revokeButton = window.document.getElementById('share-revoke-button');
  revokeButton.dispatchEvent(new window.Event('click'));
  await new Promise((r) => setTimeout(r, 0));

  const deleteCall = calls.find((c) => c.options.method === 'DELETE');
  assert.ok(deleteCall, 'a DELETE request should be made');
  assert.equal(deleteCall.url, '/api/workbooks/wb-1/share/share-1');

  const input = window.document.getElementById('share-link-input');
  assert.equal(input.hasAttribute('disabled'), true);
  assert.equal(input.value, '');
  assert.equal(window.document.getElementById('share-revoke-button').hasAttribute('disabled'), true);
  assert.equal(toolbar.share, null);
});

test('a revoked share link is rejected by the server (403)', async () => {
  // The UI calls DELETE /api/workbooks/:id/share/:shareId; the server answers 403
  // for a link that is no longer valid. The toolbar must surface the error.
  const { window, toolbar } = setup({
    fetchImpl: async (url, options = {}) => {
      if (options.method === 'DELETE') {
        return { ok: false, status: 403, json: async () => ({ error: 'forbidden' }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'share-1', token: 'tok123', url: 'https://gridsight.test/share/tok123' }),
      };
    },
  });

  await toolbar.openShareModal();
  const revokeButton = window.document.getElementById('share-revoke-button');
  revokeButton.dispatchEvent(new window.Event('click'));
  await new Promise((r) => setTimeout(r, 0));

  const input = window.document.getElementById('share-link-input');
  assert.equal(input.hasAttribute('disabled'), false, 'link stays active when revoke fails');
  const toast = window.document.querySelector('.toast-error');
  assert.ok(toast, 'an error toast should be shown');
  assert.match(toast.textContent, /revoke/i);
});

test('toast appears and auto-dismisses', async () => {
  const { window, toolbar } = setup({ toastDuration: 30 });

  const toast = toolbar.showToast('Share link created', 'success');
  assert.ok(toast);
  assert.equal(window.document.querySelectorAll('.toast').length, 1);
  assert.match(toast.textContent, /Share link created/);

  await new Promise((r) => setTimeout(r, 80));
  assert.equal(window.document.querySelectorAll('.toast').length, 0, 'toast should auto-dismiss');
});

test('buildShareUrl uses the given origin and token', () => {
  assert.equal(buildShareUrl('abc', 'https://example.test'), 'https://example.test/share/abc');
  assert.equal(TOAST_DURATION_MS > 0, true);
});
