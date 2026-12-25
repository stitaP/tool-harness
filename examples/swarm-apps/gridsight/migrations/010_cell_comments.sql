-- Migration 010: Cell comments table
-- Creates cell_comments table for commenting on cells

CREATE TABLE IF NOT EXISTS cell_comments (
    id TEXT PRIMARY KEY,
    workbook_id TEXT NOT NULL REFERENCES workbooks(id) ON DELETE CASCADE ON UPDATE CASCADE,
    sheet_name TEXT NOT NULL,
    cell_ref TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_cell_comments_workbook_sheet_cell ON cell_comments(workbook_id, sheet_name, cell_ref);
CREATE INDEX IF NOT EXISTS idx_cell_comments_user ON cell_comments(user_id);
CREATE INDEX IF NOT EXISTS idx_cell_comments_deleted ON cell_comments(deleted_at);