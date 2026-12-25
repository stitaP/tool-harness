-- US0421: QuillDeck workspace schema
-- Tables: workspace_files, file_versions, share_links, comments, comment_mentions, templates, template_categories

-- Workspace files table: stores document/slide deck metadata and content
CREATE TABLE IF NOT EXISTS workspace_files (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('document', 'slides')),
  content_json TEXT NOT NULL,
  current_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- File versions table: version history for workspace files
CREATE TABLE IF NOT EXISTS file_versions (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES workspace_files(id) ON DELETE CASCADE,
  version_num INTEGER NOT NULL,
  content_json TEXT NOT NULL,
  author_id TEXT NOT NULL,
  message TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (file_id, version_num)
);

-- Share links table: read-only link sharing for files
CREATE TABLE IF NOT EXISTS share_links (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES workspace_files(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  permission TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read', 'comment', 'edit')),
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by TEXT NOT NULL
);

-- Comments table: comments on files with mentions
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES workspace_files(id) ON DELETE CASCADE,
  version_num INTEGER NOT NULL,
  author_id TEXT NOT NULL,
  content TEXT NOT NULL,
  anchor_json TEXT,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Comment mentions table: user mentions in comments
CREATE TABLE IF NOT EXISTS comment_mentions (
  id TEXT PRIMARY KEY,
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL
);

-- Template categories table: categories for templates gallery
CREATE TABLE IF NOT EXISTS template_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  icon TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- Templates table: gallery of reusable templates
CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  category_id TEXT REFERENCES template_categories(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL CHECK (type IN ('document', 'slides')),
  content_json TEXT NOT NULL,
  thumbnail_path TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Indexes for query performance

-- Index on file_id for file_versions
CREATE INDEX IF NOT EXISTS idx_file_versions_file_id ON file_versions(file_id);

-- Index on version_num for file_versions
CREATE INDEX IF NOT EXISTS idx_file_versions_version_num ON file_versions(file_id, version_num);

-- Index on file_id for share_links
CREATE INDEX IF NOT EXISTS idx_share_links_file_id ON share_links(file_id);

-- Index on token for share_links
CREATE INDEX IF NOT EXISTS idx_share_links_token ON share_links(token);

-- Index on file_id for comments
CREATE INDEX IF NOT EXISTS idx_comments_file_id ON comments(file_id);

-- Index on version_num for comments
CREATE INDEX IF NOT EXISTS idx_comments_version_num ON comments(file_id, version_num);

-- Index on author_id for file_versions
CREATE INDEX IF NOT EXISTS idx_file_versions_author_id ON file_versions(author_id);

-- Index on author_id for comments
CREATE INDEX IF NOT EXISTS idx_comments_author_id ON comments(author_id);

-- Index on comment_id for comment_mentions
CREATE INDEX IF NOT EXISTS idx_comment_mentions_comment_id ON comment_mentions(comment_id);

-- Index on user_id for comment_mentions
CREATE INDEX IF NOT EXISTS idx_comment_mentions_user_id ON comment_mentions(user_id);

-- Index on category_id for templates
CREATE INDEX IF NOT EXISTS idx_templates_category_id ON templates(category_id);

-- Index on sort_order for template_categories
CREATE INDEX IF NOT EXISTS idx_template_categories_sort_order ON template_categories(sort_order);