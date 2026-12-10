-- Expand reaction vocabulary without rewriting existing reactions.
DROP TRIGGER chat_reactions_direct_delete;
DROP TRIGGER chat_reactions_group_delete;
DROP TRIGGER chat_reactions_direct_soft_delete;
DROP TRIGGER chat_reactions_group_soft_delete;
DROP INDEX chat_reactions_actor;
ALTER TABLE chat_reactions RENAME TO chat_reactions_legacy;
CREATE TABLE chat_reactions (
 room_kind TEXT NOT NULL CHECK(room_kind IN ('direct','group')),
 message_id TEXT NOT NULL,
 employee_id TEXT NOT NULL REFERENCES employees(id),
 emoji TEXT NOT NULL CHECK(emoji IN ('👍','❤️','😂','🔥','😢','😡','accepted','important','seen')),
 PRIMARY KEY(room_kind,message_id,employee_id)
);
CREATE INDEX chat_reactions_actor ON chat_reactions(employee_id);
INSERT INTO chat_reactions(room_kind,message_id,employee_id,emoji) SELECT room_kind,message_id,employee_id,emoji FROM chat_reactions_legacy;
DROP TABLE chat_reactions_legacy;
CREATE TRIGGER chat_reactions_direct_delete AFTER DELETE ON chat_messages BEGIN
 DELETE FROM chat_reactions WHERE room_kind='direct' AND message_id=OLD.id;
END;
CREATE TRIGGER chat_reactions_group_delete AFTER DELETE ON chat_group_messages BEGIN
 DELETE FROM chat_reactions WHERE room_kind='group' AND message_id=OLD.id;
END;
CREATE TRIGGER chat_reactions_direct_soft_delete AFTER UPDATE OF deleted_at ON chat_messages WHEN NEW.deleted_at IS NOT NULL BEGIN
 DELETE FROM chat_reactions WHERE room_kind='direct' AND message_id=NEW.id;
END;
CREATE TRIGGER chat_reactions_group_soft_delete AFTER UPDATE OF deleted_at ON chat_group_messages WHEN NEW.deleted_at IS NOT NULL BEGIN
 DELETE FROM chat_reactions WHERE room_kind='group' AND message_id=NEW.id;
END;
UPDATE app_meta SET value='54' WHERE key='schema_version';
