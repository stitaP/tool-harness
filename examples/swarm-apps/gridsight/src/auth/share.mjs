// GridSight workbook sharing module (US0091)
// Provides share token generation, verification, and database operations

import { randomBytes, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/**
 * Generate a cryptographically secure share token.
 * @returns {{token: string, tokenHash: string}} - token (hex) and its SHA-256 hash (hex)
 */
export function createShareToken() {
  const token = randomBytes(32).toString('hex'); // 64 hex chars = 32 bytes
  const tokenHash = hashToken(token);
  return { token, tokenHash };
}

/**
 * Hash a token using SHA-256.
 * @param {string} token - The token to hash
 * @returns {string} - The hex-encoded SHA-256 hash
 */
export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Verify a share token against the database.
 * @param {string} token - The share token to verify
 * @param {DatabaseSync} db - SQLite database connection
 * @returns {{workbookId: string, readOnly: boolean} | null} - Share info or null if invalid
 */
export function verifyShareToken(token, db) {
  if (typeof token !== 'string' || token.length === 0) {
    return null;
  }
  
  const tokenHash = hashToken(token);
  const share = db.prepare(
    'SELECT * FROM workbook_shares WHERE token_hash = ?'
  ).get(tokenHash);
  
  if (!share) {
    return null;
  }
  
  return getShareInfo(share);
}

/**
 * Get share info from a share record, checking validity.
 * @param {object} share - The share record from database
 * @returns {{workbookId: string, readOnly: boolean} | null}
 */
export function getShareInfo(share) {
  if (!share) return null;
  
  // Check if revoked
  if (share.revoked_at) return null;
  
  // Check if expired
  if (share.expires_at) {
    const now = new Date().toISOString();
    if (share.expires_at < now) return null;
  }
  
  return {
    workbookId: share.workbook_id,
    readOnly: true
  };
}

/**
 * Create a share record in the database.
 * @param {string} workbookId - The workbook ID
 * @param {string} tokenHash - The SHA-256 hash of the token
 * @param {string|null} expiresAt - ISO timestamp or null for no expiry
 * @param {DatabaseSync} db - SQLite database connection
 * @returns {string} - The ID of the created share record
 */
export function createShareRecord(workbookId, tokenHash, expiresAt, db) {
  const id = crypto.randomUUID();
  db.prepare(
    'INSERT INTO workbook_shares (id, workbook_id, token_hash, expires_at) VALUES (?, ?, ?, ?)'
  ).run(id, workbookId, tokenHash, expiresAt);
  return id;
}

/**
 * Revoke a share by its ID.
 * @param {string} shareId - The share record ID
 * @param {DatabaseSync} db - SQLite database connection
 * @returns {boolean} - true if revoked, false if not found
 */
export function revokeShare(shareId, db) {
  const stmt = db.prepare(
    'UPDATE workbook_shares SET revoked_at = ? WHERE id = ?'
  );
  const info = stmt.run(new Date().toISOString(), shareId);
  return info.changes > 0;
}

/**
 * Get a share record by ID.
 * @param {string} shareId - The share record ID
 * @param {DatabaseSync} db - SQLite database connection
 * @returns {object|null} - The share record or null
 */
export function getShareById(shareId, db) {
  const result = db.prepare(
    'SELECT * FROM workbook_shares WHERE id = ?'
  ).get(shareId);
  return result ?? null;
}

/**
 * Get a share record by token hash.
 * @param {string} tokenHash - The SHA-256 hash of the token
 * @param {DatabaseSync} db - SQLite database connection
 * @returns {object|null} - The share record or null
 */
export function getShareByToken(tokenHash, db) {
  return db.prepare(
    'SELECT * FROM workbook_shares WHERE token_hash = ?'
  ).get(tokenHash);
}

/**
 * Check if a share record is valid (not revoked, not expired).
 * @param {object|null} share - The share record
 * @returns {boolean} - true if valid, false otherwise
 */
export function isShareValid(share) {
  if (!share) return false;
  
  // Check if revoked
  if (share.revoked_at) return false;
  
  // Check if expired
  if (share.expires_at) {
    const now = new Date().toISOString();
    if (share.expires_at < now) return false;
  }
  
  return true;
}

// Import crypto for uuid generation
import crypto from 'node:crypto';