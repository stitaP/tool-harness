// GridSight read-only guard tests (US0095).
// Tests the readOnlyGuard middleware that enforces read-only mode for shared workbooks.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readOnlyGuard, mutatingMethod, mutatingPath } from '../src/auth/readonly-guard.mjs';
import { HttpError } from '../src/http/router.mjs';

// Mock request/response objects
function createMockReq(method, path, share = null) {
  return {
    method,
    path,
    share,
    headers: {},
    socket: { remoteAddress: '127.0.0.1' },
  };
}

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    getHeader(name) {
      return this.headers[name];
    },
    end() {},
  };
  return res;
}

function createMockNext() {
  let called = false;
  let error = null;
  const next = (err) => {
    called = true;
    error = err ?? null;
  };
  next.called = () => called;
  next.error = () => error;
  return next;
}

describe('mutatingMethod', () => {
  it('returns true for POST', () => {
    assert.equal(mutatingMethod('POST'), true);
  });
  it('returns true for PUT', () => {
    assert.equal(mutatingMethod('PUT'), true);
  });
  it('returns true for PATCH', () => {
    assert.equal(mutatingMethod('PATCH'), true);
  });
  it('returns true for DELETE', () => {
    assert.equal(mutatingMethod('DELETE'), true);
  });
  it('returns false for GET', () => {
    assert.equal(mutatingMethod('GET'), false);
  });
  it('returns false for HEAD', () => {
    assert.equal(mutatingMethod('HEAD'), false);
  });
  it('returns false for OPTIONS', () => {
    assert.equal(mutatingMethod('OPTIONS'), false);
  });
});

describe('mutatingPath', () => {
  it('returns true for /api/workbooks/1/import', () => {
    assert.equal(mutatingPath('/api/workbooks/1/import'), true);
  });
  it('returns true for /api/workbooks/1', () => {
    assert.equal(mutatingPath('/api/workbooks/1'), true);
  });
  it('returns true for /api/dashboards/1', () => {
    assert.equal(mutatingPath('/api/dashboards/1'), true);
  });
  it('returns true for /api/ml/regress', () => {
    assert.equal(mutatingPath('/api/ml/regress'), true);
  });
  it('returns true for /api/insights', () => {
    assert.equal(mutatingPath('/api/insights'), true);
  });
  it('returns true for /api/connections', () => {
    assert.equal(mutatingPath('/api/connections'), true);
  });
  it('returns false for /api/workbooks/1/comments (exception)', () => {
    assert.equal(mutatingPath('/api/workbooks/1/comments'), false);
  });
  it('returns false for /api/auth/login (exception)', () => {
    assert.equal(mutatingPath('/api/auth/login'), false);
  });
  it('returns false for /api/login (exception)', () => {
    assert.equal(mutatingPath('/api/login'), false);
  });
  it('returns false for /health (exception)', () => {
    assert.equal(mutatingPath('/health'), false);
  });
});

describe('readOnlyGuard middleware', () => {
  it('allows GET on any path for read-only share', () => {
    const req = createMockReq('GET', '/api/workbooks/1', { readOnly: true });
    const res = createMockRes();
    const next = createMockNext();
    
    readOnlyGuard(req, res, next);
    
    assert.equal(next.called(), true);
    assert.equal(next.error(), null);
  });

  it('allows POST /api/workbooks/1/comments for read-only share', () => {
    const req = createMockReq('POST', '/api/workbooks/1/comments', { readOnly: true });
    const res = createMockRes();
    const next = createMockNext();
    
    readOnlyGuard(req, res, next);
    
    assert.equal(next.called(), true);
    assert.equal(next.error(), null);
  });

  it('allows POST /api/auth/login for read-only share', () => {
    const req = createMockReq('POST', '/api/auth/login', { readOnly: true });
    const res = createMockRes();
    const next = createMockNext();
    
    readOnlyGuard(req, res, next);
    
    assert.equal(next.called(), true);
    assert.equal(next.error(), null);
  });

  it('allows GET /health for read-only share', () => {
    const req = createMockReq('GET', '/health', { readOnly: true });
    const res = createMockRes();
    const next = createMockNext();
    
    readOnlyGuard(req, res, next);
    
    assert.equal(next.called(), true);
    assert.equal(next.error(), null);
  });

  it('blocks POST /api/workbooks/1/import for read-only share', () => {
    const req = createMockReq('POST', '/api/workbooks/1/import', { readOnly: true });
    const res = createMockRes();
    const next = createMockNext();
    
    readOnlyGuard(req, res, next);
    
    assert.equal(next.called(), true);
    assert.ok(next.error() instanceof HttpError);
    assert.equal(next.error().status, 403);
    assert.equal(next.error().message, 'Read-only share: modifications not allowed');
  });

  it('blocks PUT /api/workbooks/1 for read-only share', () => {
    const req = createMockReq('PUT', '/api/workbooks/1', { readOnly: true });
    const res = createMockRes();
    const next = createMockNext();
    
    readOnlyGuard(req, res, next);
    
    assert.equal(next.called(), true);
    assert.ok(next.error() instanceof HttpError);
    assert.equal(next.error().status, 403);
  });

  it('blocks POST /api/ml/regress for read-only share', () => {
    const req = createMockReq('POST', '/api/ml/regress', { readOnly: true });
    const res = createMockRes();
    const next = createMockNext();
    
    readOnlyGuard(req, res, next);
    
    assert.equal(next.called(), true);
    assert.ok(next.error() instanceof HttpError);
    assert.equal(next.error().status, 403);
  });

  it('allows all methods when no read-only share', () => {
    const req = createMockReq('POST', '/api/workbooks/1/import', null);
    const res = createMockRes();
    const next = createMockNext();
    
    readOnlyGuard(req, res, next);
    
    assert.equal(next.called(), true);
    assert.equal(next.error(), null);
  });

  it('allows all methods when share exists but not read-only', () => {
    const req = createMockReq('POST', '/api/workbooks/1/import', { readOnly: false });
    const res = createMockRes();
    const next = createMockNext();
    
    readOnlyGuard(req, res, next);
    
    assert.equal(next.called(), true);
    assert.equal(next.error(), null);
  });

  it('allows owner session (no share) to mutate', () => {
    const req = createMockReq('POST', '/api/workbooks/1/import', undefined);
    const res = createMockRes();
    const next = createMockNext();
    
    readOnlyGuard(req, res, next);
    
    assert.equal(next.called(), true);
    assert.equal(next.error(), null);
  });
});