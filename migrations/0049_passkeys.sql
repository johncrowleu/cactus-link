-- WebAuthn credentials, scoped to the exact relying-party origin.
CREATE TABLE passkey_credentials (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 origin TEXT NOT NULL, user_handle TEXT NOT NULL, public_key TEXT NOT NULL,
 sign_count INTEGER NOT NULL CHECK(sign_count>=0), backup_eligible INTEGER NOT NULL CHECK(backup_eligible IN (0,1)),
 label TEXT NOT NULL, created_at INTEGER NOT NULL, last_used INTEGER
);
CREATE INDEX passkey_account ON passkey_credentials(account_id,origin);
CREATE TABLE passkey_challenges (
 challenge TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('register','login')),
 origin TEXT NOT NULL, account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE,
 session_hash TEXT, auth_version INTEGER, expires_at INTEGER NOT NULL
);
CREATE INDEX passkey_expiry ON passkey_challenges(expires_at);
CREATE TABLE passkey_sessions (
 token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
 credential_id TEXT NOT NULL REFERENCES passkey_credentials(id) ON DELETE CASCADE
);
CREATE INDEX passkey_session_key ON passkey_sessions(credential_id);
CREATE TRIGGER passkey_removed BEFORE DELETE ON passkey_credentials BEGIN
 UPDATE sessions SET revoked=1 WHERE token_hash IN (SELECT token_hash FROM passkey_sessions WHERE credential_id=OLD.id);
END;
-- Recovery, role/activation changes invalidate enrolled keys as well as sessions.
CREATE TRIGGER passkey_auth_changed AFTER UPDATE OF auth_version ON accounts WHEN NEW.auth_version<>OLD.auth_version
BEGIN DELETE FROM passkey_credentials WHERE account_id=NEW.id; DELETE FROM passkey_challenges WHERE account_id=NEW.id; END;
UPDATE app_meta SET value='47' WHERE key='schema_version';
