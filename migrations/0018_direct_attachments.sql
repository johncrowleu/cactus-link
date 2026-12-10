CREATE TABLE chat_direct_files (
 message_id TEXT PRIMARY KEY REFERENCES chat_messages(id),
 file_name TEXT NOT NULL,
 file_mime TEXT NOT NULL CHECK(file_mime IN ('application/pdf','image/png','image/jpeg')),
 file_hash TEXT NOT NULL,
 file_content BLOB NOT NULL CHECK(length(file_content) BETWEEN 1 AND 262144)
);
UPDATE app_meta SET value='18' WHERE key='schema_version';
