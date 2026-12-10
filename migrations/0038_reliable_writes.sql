-- Cell revisions survive deletion, so a stale editor cannot recreate a deleted value.
CREATE TABLE time_cell_versions (
 employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 day TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 PRIMARY KEY(employee_id,day)
);
CREATE INDEX time_cell_versions_period ON time_cell_versions(day,employee_id);
INSERT INTO time_cell_versions SELECT employee_id,day,1 FROM time_entries;
CREATE TRIGGER time_cell_version_insert AFTER INSERT ON time_entries BEGIN
 INSERT INTO time_cell_versions VALUES(NEW.employee_id,NEW.day,1) ON CONFLICT(employee_id,day) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER time_cell_version_update AFTER UPDATE ON time_entries BEGIN
 INSERT INTO time_cell_versions VALUES(OLD.employee_id,OLD.day,1) ON CONFLICT(employee_id,day) DO UPDATE SET version=version+1;
 INSERT INTO time_cell_versions SELECT NEW.employee_id,NEW.day,1 WHERE OLD.employee_id<>NEW.employee_id OR OLD.day<>NEW.day ON CONFLICT(employee_id,day) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER time_cell_version_delete AFTER DELETE ON time_entries BEGIN
 INSERT INTO time_cell_versions VALUES(OLD.employee_id,OLD.day,1) ON CONFLICT(employee_id,day) DO UPDATE SET version=version+1;
END;
-- Receipts are stored atomically with the task, including soft-deleted tasks.
ALTER TABLE company_tasks ADD COLUMN request_nonce TEXT;
ALTER TABLE company_tasks ADD COLUMN request_hash TEXT;
CREATE UNIQUE INDEX task_request_nonce ON company_tasks(creator_id,request_nonce) WHERE request_nonce IS NOT NULL;
UPDATE app_meta SET value='38' WHERE key='schema_version';
