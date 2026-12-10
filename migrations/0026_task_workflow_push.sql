-- Existing tasks retain their status; stages fall back to the matching default.
ALTER TABLE task_projects ADD COLUMN stages TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(stages));
ALTER TABLE company_tasks ADD COLUMN stage_id TEXT;
CREATE INDEX tasks_project_stage ON company_tasks(project_id,stage_id);
ALTER TABLE push_devices ADD COLUMN p256dh TEXT;
ALTER TABLE push_devices ADD COLUMN auth_secret TEXT;
ALTER TABLE push_devices ADD COLUMN delivery_status TEXT;
ALTER TABLE push_devices ADD COLUMN delivered_at INTEGER;
ALTER TABLE push_devices ADD COLUMN last_error_at INTEGER;
ALTER TABLE push_devices ADD COLUMN sending_until INTEGER NOT NULL DEFAULT 0;
UPDATE app_meta SET value='26' WHERE key='schema_version';
