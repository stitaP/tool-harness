-- Migration 009: Workbook sharing model
-- Creates workbook_shares table for read-only link sharing

CREATE TABLE IF NOT EXISTS workbook_shares (
    id TEXT PRIMARY KEY,
    workbook_id TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT,
    revoked_at TEXT,
    FOREIGN KEY (workbook_id) REFERENCES workbooks(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workbook_shares_token_hash ON workbook_shares(token_hash);