/**
 * Tests for workbook sharing functionality (US0091)
 */

import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createShareToken, hashToken, verifyShareToken, createShareRecord, revokeShare, getShareById, isShareValid } from '../src/auth/share.mjs';

// Test database setup
let testDb;

before(() => {
    testDb = new DatabaseSync(':memory:');
    testDb.exec(`
        CREATE TABLE workbook_shares (
            id TEXT PRIMARY KEY,
            workbook_id TEXT NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            created_at TEXT DEFAULT (datetime('now')),
            expires_at TEXT,
            revoked_at TEXT
        );
        CREATE UNIQUE INDEX idx_workbook_shares_token_hash ON workbook_shares(token_hash);
    `);
});

after(() => {
    testDb.close();
});

describe('createShareToken', () => {
    it('returns a token and its hash', () => {
        const { token, tokenHash } = createShareToken();
        assert.equal(typeof token, 'string');
        assert.equal(typeof tokenHash, 'string');
        assert.equal(token.length, 64); // 32 bytes = 64 hex chars
        assert.equal(tokenHash.length, 64); // SHA-256 = 64 hex chars
    });

    it('generates unique tokens', () => {
        const tokens = new Set();
        for (let i = 0; i < 100; i++) {
            const { token } = createShareToken();
            tokens.add(token);
        }
        assert.equal(tokens.size, 100);
    });
});

describe('hashToken', () => {
    it('returns consistent SHA-256 hash', () => {
        const token = 'test-token-123';
        const hash = hashToken(token);
        assert.equal(hash, hashToken(token));
        assert.equal(hash.length, 64);
    });

    it('produces different hashes for different tokens', () => {
        const hash1 = hashToken('token1');
        const hash2 = hashToken('token2');
        assert.notEqual(hash1, hash2);
    });
});

describe('verifyShareToken', () => {
    it('returns null for non-existent token', () => {
        const result = verifyShareToken('nonexistent', testDb);
        assert.equal(result, null);
    });

    it('returns share info for valid token', () => {
        const { token, tokenHash } = createShareToken();
        createShareRecord('workbook-1', tokenHash, null, testDb);
        
        const result = verifyShareToken(token, testDb);
        assert.equal(result.workbookId, 'workbook-1');
        assert.equal(result.readOnly, true);
    });

    it('returns null for revoked token', () => {
        const { token, tokenHash } = createShareToken();
        const shareId = createShareRecord('workbook-2', tokenHash, null, testDb);
        revokeShare(shareId, testDb);
        
        const result = verifyShareToken(token, testDb);
        assert.equal(result, null);
    });

    it('returns null for expired token', () => {
        const { token, tokenHash } = createShareToken();
        const expiredAt = new Date(Date.now() - 10000).toISOString();
        createShareRecord('workbook-3', tokenHash, expiredAt, testDb);
        
        const result = verifyShareToken(token, testDb);
        assert.equal(result, null);
    });

    it('returns share info for valid future expiry token', () => {
        const { token, tokenHash } = createShareToken();
        const futureExpiry = new Date(Date.now() + 86400000).toISOString(); // 1 day
        createShareRecord('workbook-4', tokenHash, futureExpiry, testDb);
        
        const result = verifyShareToken(token, testDb);
        assert.equal(result.workbookId, 'workbook-4');
        assert.equal(result.readOnly, true);
    });
});

describe('createShareRecord', () => {
    it('creates a share record and returns the ID', () => {
        const { token, tokenHash } = createShareToken();
        const id = createShareRecord('workbook-5', tokenHash, null, testDb);
        assert.equal(typeof id, 'string');
        assert.ok(id.length > 0, 'ID should be a non-empty string');
    });

    it('creates share with expiry', () => {
        const { token, tokenHash } = createShareToken();
        const expiresAt = new Date(Date.now() + 86400000).toISOString();
        const id = createShareRecord('workbook-6', tokenHash, expiresAt, testDb);
        assert.equal(typeof id, 'string');
        assert.ok(id.length > 0, 'ID should be a non-empty string');
    });
});

describe('revokeShare', () => {
    it('revokes a share by ID', () => {
        const { token, tokenHash } = createShareToken();
        const shareId = createShareRecord('workbook-7', tokenHash, null, testDb);
        
        const result = revokeShare(shareId, testDb);
        assert.equal(result, true);
        
        const verify = verifyShareToken(token, testDb);
        assert.equal(verify, null);
    });

    it('returns false for non-existent share', () => {
        const result = revokeShare('non-existent-id', testDb);
        assert.equal(result, false);
    });
});

describe('getShareById', () => {
    it('returns share record by ID', () => {
        const { token, tokenHash } = createShareToken();
        const shareId = createShareRecord('workbook-8', tokenHash, null, testDb);
        
        const share = getShareById(shareId, testDb);
        assert.equal(share.workbook_id, 'workbook-8');
        assert.equal(share.token_hash, tokenHash);
    });

    it('returns null for non-existent ID', () => {
        const share = getShareById('non-existent-id', testDb);
        assert.equal(share, null);
    });
});

describe('isShareValid', () => {
    it('returns true for valid share', () => {
        const share = {
            id: 'share-1',
            workbook_id: 'workbook-9',
            token_hash: 'hash1',
            created_at: new Date().toISOString(),
            expires_at: null,
            revoked_at: null
        };
        assert.equal(isShareValid(share), true);
    });

    it('returns false for revoked share', () => {
        const share = {
            id: 'share-2',
            workbook_id: 'workbook-10',
            token_hash: 'hash2',
            created_at: new Date().toISOString(),
            expires_at: null,
            revoked_at: new Date().toISOString()
        };
        assert.equal(isShareValid(share), false);
    });

    it('returns false for expired share', () => {
        const share = {
            id: 'share-3',
            workbook_id: 'workbook-11',
            token_hash: 'hash3',
            created_at: new Date().toISOString(),
            expires_at: new Date(Date.now() - 10000).toISOString(),
            revoked_at: null
        };
        assert.equal(isShareValid(share), false);
    });

    it('returns false for null share', () => {
        assert.equal(isShareValid(null), false);
    });
});

describe('Integration: Full share flow', () => {
    it('creates, verifies, and revokes a share', () => {
        // Create share
        const { token, tokenHash } = createShareToken();
        const shareId = createShareRecord('workbook-100', tokenHash, null, testDb);
        assert.ok(shareId.length > 0);
        
        // Verify works
        const verified = verifyShareToken(token, testDb);
        assert.equal(verified.workbookId, 'workbook-100');
        assert.equal(verified.readOnly, true);
        
        // Revoke
        const revoked = revokeShare(shareId, testDb);
        assert.equal(revoked, true);
        
        // Verify fails after revocation
        const afterRevoke = verifyShareToken(token, testDb);
        assert.equal(afterRevoke, null);
    });
});