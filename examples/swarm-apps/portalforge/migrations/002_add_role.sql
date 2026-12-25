-- US0261: Add the role column to accounts.
-- Roles: owner, writer, reader. Existing accounts default to 'reader'.
ALTER TABLE accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'reader';
