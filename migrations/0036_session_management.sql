CREATE TABLE session_devices (
 token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
 public_id TEXT NOT NULL UNIQUE,
 device TEXT NOT NULL DEFAULT 'Не определено',
 last_seen INTEGER NOT NULL
);
INSERT INTO session_devices(token_hash,public_id,last_seen)
 SELECT token_hash,lower(hex(randomblob(16))),issued_at FROM sessions;
CREATE TRIGGER session_devices_insert AFTER INSERT ON sessions BEGIN
 INSERT INTO session_devices(token_hash,public_id,last_seen)
 VALUES(NEW.token_hash,lower(hex(randomblob(16))),NEW.issued_at);
END;
CREATE INDEX audit_actor_time ON audit_events(actor_id,created_at DESC,id DESC);
UPDATE app_meta SET value='36' WHERE key='schema_version';
