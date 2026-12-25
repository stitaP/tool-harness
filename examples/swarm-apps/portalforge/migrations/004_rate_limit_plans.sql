-- US0263: Rate limit plans and sliding-window tracking for API keys.
-- Adds rate_limit_plans table with default plans (free, pro) and a plan_id FK on api_keys.
-- Creates rate_limit_windows table for sliding-window rate limiting (per-minute and daily).

-- Rate limit plans: id is a slug (free, pro, custom), rpm = requests per minute, rpd = requests per day.
CREATE TABLE IF NOT EXISTS rate_limit_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  rpm INTEGER NOT NULL,
  rpd INTEGER NOT NULL
);

-- Default plans as specified in the card.
INSERT OR IGNORE INTO rate_limit_plans (id, name, rpm, rpd) VALUES
  ('free', 'Free', 60, 1000),
  ('pro', 'Pro', 300, 50000);

-- Add plan_id column to api_keys with default 'free' (FK to rate_limit_plans).
-- Note: SQLite doesn't support ADD COLUMN with FK directly, so we add the column
-- and the FK is enforced by application logic / triggers if needed.
-- The default 'free' plan_id is set in the application layer when creating keys.
-- Use a workaround for idempotency: add column only if it doesn't exist.
-- SQLite doesn't support IF NOT EXISTS for ALTER TABLE ADD COLUMN, so we use a PRAGMA check.
-- This will be handled by the application migration runner which checks column existence.
ALTER TABLE api_keys ADD COLUMN plan_id TEXT NOT NULL DEFAULT 'free';

-- Create index for plan_id lookups.
CREATE INDEX IF NOT EXISTS idx_api_keys_plan ON api_keys(plan_id);

-- Sliding-window rate limit tracking table.
-- key_id references api_keys.id, window_start is the start of the window (minute or day),
-- count is the number of requests in that window.
CREATE TABLE IF NOT EXISTS rate_limit_windows (
  key_id TEXT NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  window_start INTEGER NOT NULL, -- Unix timestamp in milliseconds (start of minute or day)
  window_type TEXT NOT NULL CHECK (window_type IN ('minute', 'day')),
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key_id, window_start, window_type)
);

-- Index for efficient cleanup of old windows.
CREATE INDEX IF NOT EXISTS idx_rate_limit_windows_key_time ON rate_limit_windows(key_id, window_start);