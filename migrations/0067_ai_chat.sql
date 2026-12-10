-- Private AI conversations. Separate from employee-to-employee messenger.
CREATE TABLE ai_conversations (
 id TEXT PRIMARY KEY,
 employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 mode TEXT NOT NULL CHECK(mode IN ('chat','demo')),
 title TEXT NOT NULL DEFAULT 'Новый диалог',
 messages TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(messages)),
 revision INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL,
 updated INTEGER NOT NULL,
 lease TEXT NOT NULL DEFAULT '',
 lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ai_conversations_employee ON ai_conversations(employee_id,mode,updated DESC);
