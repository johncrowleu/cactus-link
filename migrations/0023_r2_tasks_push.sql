-- Private immutable objects. A reservation counts against the limit before R2 is written.
CREATE TABLE storage_objects(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN ('document','chat','avatar','task')), filename TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 52428800), hash TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','ready','deleting')), created_at INTEGER NOT NULL);
CREATE INDEX storage_owner ON storage_objects(owner_id,created_at);
CREATE TRIGGER storage_quota BEFORE INSERT ON storage_objects WHEN (SELECT coalesce(sum(bytes),0) FROM storage_objects)+NEW.bytes>9000000000 BEGIN SELECT RAISE(ABORT,'storage_quota'); END;
ALTER TABLE admin_documents ADD COLUMN object_id TEXT REFERENCES storage_objects(id);
-- Retain existing attachments and widen allowed types for R2-backed files.
CREATE TABLE chat_direct_files_next(message_id TEXT PRIMARY KEY REFERENCES chat_messages(id),file_name TEXT NOT NULL,file_mime TEXT NOT NULL,file_hash TEXT NOT NULL,file_content BLOB NOT NULL CHECK(length(file_content) BETWEEN 1 AND 262144),object_id TEXT REFERENCES storage_objects(id));
INSERT INTO chat_direct_files_next(message_id,file_name,file_mime,file_hash,file_content) SELECT message_id,file_name,file_mime,file_hash,file_content FROM chat_direct_files;
DROP TABLE chat_direct_files;
ALTER TABLE chat_direct_files_next RENAME TO chat_direct_files;
ALTER TABLE chat_group_messages ADD COLUMN object_id TEXT REFERENCES storage_objects(id);
ALTER TABLE employee_avatars ADD COLUMN object_id TEXT REFERENCES storage_objects(id);
CREATE TABLE task_projects(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL,creator_id TEXT NOT NULL REFERENCES employees(id),created TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)));
CREATE TABLE task_flows(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL,manager_id TEXT NOT NULL REFERENCES employees(id),project_id TEXT REFERENCES task_projects(id),active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)));
CREATE TABLE task_templates(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL,priority TEXT NOT NULL,assignee_id TEXT REFERENCES employees(id),project_id TEXT REFERENCES task_projects(id),flow_id TEXT REFERENCES task_flows(id),checklist TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(checklist)),creator_id TEXT NOT NULL REFERENCES employees(id),active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)));
ALTER TABLE company_tasks ADD COLUMN project_id TEXT REFERENCES task_projects(id);
ALTER TABLE company_tasks ADD COLUMN flow_id TEXT REFERENCES task_flows(id);
ALTER TABLE company_tasks ADD COLUMN started TEXT;
ALTER TABLE company_tasks ADD COLUMN finished TEXT;
CREATE TABLE task_checklist(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES company_tasks(id),title TEXT NOT NULL,done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0,1)),ordinal INTEGER NOT NULL);
CREATE TABLE task_attachments(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES company_tasks(id),object_id TEXT NOT NULL REFERENCES storage_objects(id),uploaded_by TEXT NOT NULL,created TEXT NOT NULL,UNIQUE(task_id,object_id));
CREATE INDEX tasks_project ON company_tasks(project_id,status);
CREATE INDEX tasks_flow ON company_tasks(flow_id,status);
CREATE TABLE push_devices(id TEXT PRIMARY KEY,employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,session_hash TEXT NOT NULL,endpoint TEXT NOT NULL UNIQUE,app_origin TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,last_delivered INTEGER NOT NULL DEFAULT 0);
CREATE INDEX push_employee ON push_devices(employee_id);
CREATE TABLE push_queue(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,kind TEXT NOT NULL CHECK(kind IN ('task','message','notification')),created INTEGER NOT NULL);
CREATE INDEX push_queue_time ON push_queue(created);
CREATE INDEX push_queue_recipient ON push_queue(employee_id,seq);
CREATE TRIGGER admin_documents_r2_insert BEFORE INSERT ON admin_documents WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND state='ready' AND purpose='document') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
CREATE TRIGGER admin_documents_r2_update BEFORE UPDATE OF object_id ON admin_documents WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND state='ready' AND purpose='document') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
CREATE TRIGGER chat_direct_files_r2_insert BEFORE INSERT ON chat_direct_files WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND state='ready' AND purpose='chat') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
CREATE TRIGGER chat_direct_files_r2_update BEFORE UPDATE OF object_id ON chat_direct_files WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND state='ready' AND purpose='chat') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
CREATE TRIGGER chat_group_messages_r2_insert BEFORE INSERT ON chat_group_messages WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND state='ready' AND purpose='chat') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
CREATE TRIGGER chat_group_messages_r2_update BEFORE UPDATE OF object_id ON chat_group_messages WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND state='ready' AND purpose='chat') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
CREATE TRIGGER employee_avatars_r2_insert BEFORE INSERT ON employee_avatars WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND state='ready' AND purpose='avatar') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
CREATE TRIGGER employee_avatars_r2_update BEFORE UPDATE OF object_id ON employee_avatars WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND state='ready' AND purpose='avatar') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
CREATE TRIGGER task_attachments_r2_insert BEFORE INSERT ON task_attachments WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND state='ready' AND purpose='task') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
CREATE TRIGGER task_attachments_r2_update BEFORE UPDATE OF object_id ON task_attachments WHEN NEW.object_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storage_objects WHERE id=NEW.object_id AND state='ready' AND purpose='task') BEGIN SELECT RAISE(ABORT,'invalid_storage_object'); END;
DROP VIEW users;
CREATE VIEW users AS
SELECT e.id,e.display_name AS name,e.warehouse,e.department,a.email,
       CASE WHEN a.role_key IN ('owner','administrator') THEN 'admin'
         WHEN EXISTS (SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='revision.manage' AND p.allowed=1) THEN 'manager'
         ELSE 'employee' END AS role,
       CASE WHEN a.role_key IN ('owner','administrator') OR EXISTS (SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='chat.use' AND p.allowed=1) THEN 1 ELSE 0 END AS can_chat,
       CASE WHEN a.role_key IN ('owner','administrator','deputy') OR EXISTS (SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key IN ('tasks.read','tasks.write') AND p.allowed=1) THEN 1 ELSE 0 END AS can_tasks,
       CASE WHEN a.active=1 AND e.active=1 THEN 1 ELSE 0 END AS active
FROM employees e JOIN accounts a ON a.employee_id=e.id;
CREATE TRIGGER push_quiz_new AFTER INSERT ON quiz_jobs BEGIN
  INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created) VALUES('quiz:'||NEW.id,NEW.employee,'notification',CAST(unixepoch('now')*1000 AS INTEGER)); END;
CREATE TRIGGER push_vacation_new AFTER INSERT ON vacations WHEN NEW.status='requested' BEGIN
  INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created) SELECT 'vac:'||NEW.id||':'||a.employee_id,a.employee_id,'notification',NEW.created_at FROM accounts a JOIN employees e ON e.id=a.employee_id WHERE a.role_key IN('owner','administrator') AND a.active=1 AND e.active=1 AND a.employee_id<>NEW.employee_id; END;
CREATE TRIGGER push_vacation_decide AFTER UPDATE OF status ON vacations WHEN NEW.status IN ('approved','declined') AND NEW.status<>OLD.status BEGIN
  INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created) VALUES('vac:'||NEW.id||':'||NEW.status,NEW.employee_id,'notification',CAST(unixepoch('now')*1000 AS INTEGER)); END;
UPDATE app_meta SET value='23'  WHERE key='schema_version';
