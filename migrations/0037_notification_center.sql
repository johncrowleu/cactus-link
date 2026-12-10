-- Personal notification policy belongs to the authenticated browser subscription.
ALTER TABLE push_devices ADD COLUMN kind_mask INTEGER NOT NULL DEFAULT 7 CHECK(kind_mask BETWEEN 0 AND 7);
ALTER TABLE push_devices ADD COLUMN vibrate INTEGER NOT NULL DEFAULT 1 CHECK(vibrate IN (0,1));
ALTER TABLE push_queue ADD COLUMN target_task TEXT;
ALTER TABLE push_queue ADD COLUMN notice_type TEXT CHECK(notice_type IN ('assigned','changed','comment'));
CREATE TABLE task_notification_history (
 id TEXT PRIMARY KEY,
 employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 task_id TEXT NOT NULL REFERENCES company_tasks(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('assigned','changed','comment')),
 created INTEGER NOT NULL
);
CREATE INDEX task_notice_person_time ON task_notification_history(employee_id,created DESC);
CREATE INDEX task_notice_expiry ON task_notification_history(created);
CREATE TRIGGER task_notice_from_push AFTER INSERT ON push_queue WHEN NEW.kind='task' AND NEW.target_task IS NOT NULL AND NEW.notice_type IS NOT NULL BEGIN
 INSERT OR IGNORE INTO task_notification_history(id,employee_id,task_id,kind,created) VALUES(NEW.id,NEW.employee_id,NEW.target_task,NEW.notice_type,NEW.created);
END;
UPDATE app_meta SET value='37' WHERE key='schema_version';
