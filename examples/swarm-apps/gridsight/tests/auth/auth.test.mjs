import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  createRateLimiter,
  issueCsrfToken,
  csrfMatches,
  parseCookies,
} from '../../src/auth/auth.mjs';

test('hashPassword and verifyPassword validate matching passwords', () => {
  const stored = hashPassword('correct-horse');
  assert.equal(verifyPassword('correct-horse', stored), true);
  assert.equal(verifyPassword('wrong-horse', stored), false);
});

test('rate limiter allows up to max calls and blocks thereafter', () => {
  const lim = createRateLimiter({ windowMs: 1000, max: 2 });
  assert.equal(lim.check('ip1'), true);
  assert.equal(lim.check('ip1'), true);
  assert.equal(lim.check('ip1'), false);
});

test('CSRF token matching and cookie parsing work', () => {
  const tok = issueCsrfToken();
  assert.equal(csrfMatches(tok, tok), true);
  assert.equal(csrfMatches(tok, 'other'), false);
  const parsed = parseCookies(`a=1; gridsight_csrf=${tok}`);
  assert.equal(parsed.a, '1');
  assert.equal(parsed.gridsight_csrf, tok);
});
