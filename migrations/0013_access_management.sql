CREATE TABLE departments (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL UNIQUE COLLATE NOCASE,
 parent_id TEXT REFERENCES departments(id),
 leader_id TEXT REFERENCES employees(id),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 CHECK(id IS NOT parent_id)
);
ALTER TABLE employees ADD COLUMN department_id TEXT REFERENCES departments(id);
CREATE INDEX employees_department_id ON employees(department_id,active);
CREATE TABLE account_invites (
 token_hash TEXT PRIMARY KEY,
 account_id TEXT NOT NULL REFERENCES accounts(id),
 issued_by TEXT NOT NULL REFERENCES employees(id),
 purpose TEXT NOT NULL CHECK(purpose IN ('enroll','reset')),
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 used_at INTEGER
);
CREATE INDEX account_invites_account ON account_invites(account_id,used_at);
UPDATE app_meta SET value='13' WHERE key='schema_version';
