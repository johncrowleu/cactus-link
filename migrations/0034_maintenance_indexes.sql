-- Indexes for bounded session maintenance and attachment reference lookups.
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at,token_hash);
CREATE INDEX IF NOT EXISTS storage_created ON storage_objects(created_at,id);
CREATE INDEX IF NOT EXISTS documents_object_ref ON admin_documents(object_id) WHERE object_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS direct_files_object_ref ON chat_direct_files(object_id) WHERE object_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS group_messages_object_ref ON chat_group_messages(object_id) WHERE object_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS avatars_object_ref ON employee_avatars(object_id) WHERE object_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS task_attachments_object_ref ON task_attachments(object_id);
UPDATE app_meta SET value='34' WHERE key='schema_version';
