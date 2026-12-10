ALTER TABLE revision_preparation ADD COLUMN participant_roles_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(participant_roles_json));
CREATE TABLE announcements (
 id TEXT PRIMARY KEY, sender TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 title TEXT NOT NULL, message TEXT NOT NULL, important INTEGER NOT NULL CHECK(important IN(0,1)),
 require_ack INTEGER NOT NULL CHECK(require_ack IN(0,1)), created INTEGER NOT NULL, publish_at INTEGER NOT NULL
);
CREATE TABLE announcement_recipients (
 announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
 employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 read_at INTEGER, ack_at INTEGER, PRIMARY KEY(announcement_id,employee_id)
);
CREATE INDEX announcements_due ON announcements(publish_at);
CREATE INDEX announcements_recipient ON announcement_recipients(employee_id,announcement_id);
CREATE TRIGGER announcement_read_from_inbox AFTER INSERT ON notification_reads WHEN NEW.notification_key LIKE 'announcement:%' BEGIN
 UPDATE announcement_recipients SET read_at=coalesce(read_at,unixepoch('now')*1000) WHERE announcement_id=substr(NEW.notification_key,14) AND employee_id=NEW.employee_id AND EXISTS(SELECT 1 FROM announcements n WHERE n.id=announcement_id AND n.publish_at<=unixepoch('now')*1000+999);
END;
UPDATE app_meta SET value='44' WHERE key='schema_version';
