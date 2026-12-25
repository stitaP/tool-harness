// Unit tests for the cell comments server routes (US0098).
// Covers the comment-specific read-only guard and the route registration.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../../../src/http/router.mjs';
import { HttpError } from '../../../src/http/router.mjs';
import {
  registerCommentRoutesServer,
  commentReadOnlyGuard,
} from '../../../src/server/routes/comments.mjs';

function mockReq(method, { share = null, user = null } = {}) {
  return { method, path: '/api/workbooks/wb-1/comments', share, user };
}

function mockNext() {
  const state = { called: false, error: null };
  const next = (error) => {
    state.called = true;
    state.error = error ?? null;
  };
  state.next = next;
  return state;
}

describe('commentReadOnlyGuard', () => {
  test('allows GET for a read-only share', () => {
    const state = mockNext();
    commentReadOnlyGuard(mockReq('GET', { share: { readOnly: true } }), {}, state.next);
    assert.equal(state.called, true);
    assert.equal(state.error, null);
  });

  test('blocks PUT and DELETE for a read-only share', () => {
    for (const method of ['PUT', 'DELETE']) {
      const state = mockNext();
      commentReadOnlyGuard(mockReq(method, { share: { readOnly: true } }), {}, state.next);
      assert.equal(state.called, true);
      assert.ok(state.error instanceof HttpError);
      assert.equal(state.error.status, 403);
    }
  });

  test('blocks POST for an authenticated collaborator on a read-only share', () => {
    const state = mockNext();
    commentReadOnlyGuard(
      mockReq('POST', { share: { readOnly: true }, user: { id: 7 } }),
      {},
      state.next,
    );
    assert.equal(state.called, true);
    assert.ok(state.error instanceof HttpError);
    assert.equal(state.error.status, 403);
  });

  test('allows writes when there is no share', () => {
    const state = mockNext();
    commentReadOnlyGuard(mockReq('POST', { user: { id: 7 } }), {}, state.next);
    assert.equal(state.called, true);
    assert.equal(state.error, null);
  });
});

describe('registerCommentRoutesServer', () => {
  test('registers the four comment routes and the read-only guard', () => {
    const router = new Router();
    registerCommentRoutesServer(router, {});
    const paths = router.routes.map((route) => `${route.method} ${route.path}`);
    assert.ok(paths.includes('GET /api/workbooks/:id/comments'));
    assert.ok(paths.includes('POST /api/workbooks/:id/comments'));
    assert.ok(paths.includes('PUT /api/workbooks/:id/comments/:commentId'));
    assert.ok(paths.includes('DELETE /api/workbooks/:id/comments/:commentId'));
    assert.ok(router.middleware.includes(commentReadOnlyGuard));
  });
});
