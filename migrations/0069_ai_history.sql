ALTER TABLE ai_conversations ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_conversations ADD COLUMN message_count INTEGER NOT NULL DEFAULT 0;
CREATE TABLE ai_messages (
 conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
 seq INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)),
 PRIMARY KEY(conversation_id,seq)
);
INSERT INTO ai_messages(conversation_id,seq,payload)
 SELECT c.id,CAST(j.key AS INTEGER),j.value FROM ai_conversations c,json_each(c.messages) j;
UPDATE ai_conversations SET message_count=json_array_length(messages),messages='[]';
CREATE INDEX ai_history_list ON ai_conversations(employee_id,mode,archived,pinned DESC,updated DESC,id);
CREATE TRIGGER ai_history_append AFTER UPDATE OF messages ON ai_conversations WHEN json_array_length(NEW.messages)>0 BEGIN
 INSERT INTO ai_messages(conversation_id,seq,payload) SELECT NEW.id,NEW.message_count-json_array_length(NEW.messages)+CAST(key AS INTEGER),value FROM json_each(NEW.messages);
 UPDATE ai_conversations SET messages='[]' WHERE id=NEW.id;
END;
CREATE TABLE ai_consents(employee_id TEXT PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,cloud INTEGER NOT NULL CHECK(cloud IN (0,1)),training INTEGER NOT NULL CHECK(training IN (0,1)));
UPDATE app_meta SET value='58' WHERE key='schema_version';
