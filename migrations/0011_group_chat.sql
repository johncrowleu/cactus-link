CREATE TABLE chat_groups (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES employees(id),
  created TEXT NOT NULL
);
CREATE TABLE chat_group_members (
  group_id TEXT NOT NULL REFERENCES chat_groups(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  last_read_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(group_id,employee_id)
);
CREATE INDEX chat_group_members_employee ON chat_group_members(employee_id,group_id);
CREATE TABLE chat_group_messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  group_id TEXT NOT NULL REFERENCES chat_groups(id),
  sender_id TEXT NOT NULL REFERENCES employees(id),
  nonce TEXT NOT NULL,
  content TEXT NOT NULL,
  sent TEXT NOT NULL,
  file_name TEXT,
  file_mime TEXT,
  file_hash TEXT,
  file_content BLOB,
  UNIQUE(sender_id,nonce)
);
CREATE INDEX chat_group_messages_page ON chat_group_messages(group_id,seq);
UPDATE app_meta SET value='11' WHERE key='schema_version';
