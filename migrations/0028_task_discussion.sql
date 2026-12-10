ALTER TABLE company_task_comments ADD COLUMN object_id TEXT REFERENCES storage_objects(id);
ALTER TABLE company_task_comments ADD COLUMN reply_id TEXT REFERENCES company_task_comments(id);
ALTER TABLE company_task_comments ADD COLUMN nonce TEXT;
CREATE UNIQUE INDEX task_comment_nonce ON company_task_comments(task_id,author_id,nonce) WHERE nonce IS NOT NULL;
CREATE INDEX task_comment_object ON company_task_comments(object_id);
CREATE TABLE discussion_mentions (
  kind TEXT NOT NULL CHECK(kind IN ('task','direct','group')),
  message_id TEXT NOT NULL,
  employee_id TEXT NOT NULL REFERENCES employees(id),
  PRIMARY KEY(kind,message_id,employee_id)
);
CREATE INDEX discussion_mention_employee ON discussion_mentions(employee_id,kind,message_id);
CREATE TRIGGER task_comment_file_guard BEFORE INSERT ON company_task_comments WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND owner_id=NEW.author_id AND purpose='task' AND state='ready') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
UPDATE app_meta SET value='28' WHERE key='schema_version';
