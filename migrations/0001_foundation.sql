-- Foundation only; business tables must be derived from source parity analysis.
CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO app_meta VALUES ('schema_version','1');
CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY, display_name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0 CHECK(active IN(0,1))
);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, employee_id TEXT NOT NULL REFERENCES employees(id),
  email TEXT NOT NULL COLLATE NOCASE UNIQUE, active INTEGER NOT NULL DEFAULT 0 CHECK(active IN(0,1)),
  role_key TEXT NOT NULL, auth_version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS password_records (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id), scheme TEXT NOT NULL,
  salt TEXT NOT NULL, rounds INTEGER NOT NULL CHECK(rounds>0), hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id),
  auth_version INTEGER NOT NULL, issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN(0,1))
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id,expires_at);
CREATE TABLE IF NOT EXISTS permission_overrides (
  account_id TEXT NOT NULL REFERENCES accounts(id), permission_key TEXT NOT NULL,
  allowed INTEGER NOT NULL CHECK(allowed IN(0,1)), PRIMARY KEY(account_id,permission_key)
);
CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY, actor_id TEXT, event_type TEXT NOT NULL, entity_id TEXT,
  created_at INTEGER NOT NULL, detail_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS audit_time ON audit_events(created_at);
-- Immutable migration staging; never expose through RPC or static assets.
CREATE TABLE IF NOT EXISTS import_runs (
  id TEXT PRIMARY KEY, source_kind TEXT NOT NULL, source_sha256 TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN('staged','verified','rejected'))
);
CREATE TABLE IF NOT EXISTS legacy_chunks (
  import_id TEXT NOT NULL REFERENCES import_runs(id), workbook_key TEXT NOT NULL,
  sheet_key TEXT NOT NULL, start_row INTEGER NOT NULL, end_row INTEGER NOT NULL,
  chunk_no INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL, sha256 TEXT NOT NULL,
  PRIMARY KEY(import_id,workbook_key,sheet_key,start_row,chunk_no)
);
