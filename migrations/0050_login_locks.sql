CREATE TABLE account_login_locks (
 account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 failures INTEGER NOT NULL CHECK(failures BETWEEN 1 AND 3),
 locked_at INTEGER,
 CHECK((failures=3 AND locked_at IS NOT NULL) OR (failures<3 AND locked_at IS NULL))
);
UPDATE app_meta SET value='48' WHERE key='schema_version';
