ALTER TABLE vacations ADD COLUMN source_id TEXT REFERENCES vacations(id);
ALTER TABLE vacations ADD COLUMN reason TEXT NOT NULL DEFAULT '';
ALTER TABLE vacations ADD COLUMN decision_note TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX vacation_move_pending ON vacations(source_id)
 WHERE source_id IS NOT NULL AND status='requested';
CREATE TRIGGER vacation_move_apply
AFTER UPDATE OF status ON vacations
WHEN NEW.status='approved' AND OLD.status='requested' AND NEW.source_id IS NOT NULL
BEGIN
  UPDATE vacations SET status='cancelled',
    decision_at=NEW.decision_at,decision_by=NEW.decision_by,decision_note='Перенесён'
  WHERE id=NEW.source_id AND employee_id=NEW.employee_id AND status='approved';
END;

CREATE TABLE employee_avatars (
 employee_id TEXT PRIMARY KEY REFERENCES employees(id),
 mime TEXT NOT NULL CHECK(mime IN ('image/png','image/jpeg','image/webp')),
 image BLOB NOT NULL CHECK(length(image) BETWEEN 1 AND 102400),
 updated TEXT NOT NULL
);
CREATE TABLE notification_reads (
 employee_id TEXT NOT NULL REFERENCES employees(id),
 notification_key TEXT NOT NULL,
 read_at TEXT NOT NULL,
 PRIMARY KEY(employee_id,notification_key)
);
UPDATE app_meta SET value='12' WHERE key='schema_version';
