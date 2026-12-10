-- Preserve the latest activity when a session is logged out, revoked or pruned.
CREATE TABLE employee_presence (
 employee_id TEXT PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
 last_seen INTEGER NOT NULL CHECK(last_seen>=0)
);
INSERT INTO employee_presence(employee_id,last_seen)
 SELECT a.employee_id,max(d.last_seen) FROM session_devices d JOIN sessions s ON s.token_hash=d.token_hash JOIN accounts a ON a.id=s.account_id GROUP BY a.employee_id;
CREATE TRIGGER employee_presence_device_insert AFTER INSERT ON session_devices BEGIN
 INSERT INTO employee_presence(employee_id,last_seen)
 SELECT a.employee_id,NEW.last_seen FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=NEW.token_hash
 ON CONFLICT(employee_id) DO UPDATE SET last_seen=max(last_seen,excluded.last_seen);
END;
CREATE TRIGGER employee_presence_device_update AFTER UPDATE OF last_seen ON session_devices BEGIN
 INSERT INTO employee_presence(employee_id,last_seen)
 SELECT a.employee_id,NEW.last_seen FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=NEW.token_hash
 ON CONFLICT(employee_id) DO UPDATE SET last_seen=max(last_seen,excluded.last_seen);
END;
UPDATE app_meta SET value='57' WHERE key='schema_version';
