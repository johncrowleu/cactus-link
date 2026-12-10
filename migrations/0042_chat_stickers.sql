CREATE TABLE chat_sticker_packs(
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES employees(id),
  title TEXT NOT NULL,
  created TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN(0,1))
);
CREATE INDEX chat_sticker_packs_owner ON chat_sticker_packs(owner_id,archived,created);
CREATE TABLE chat_stickers(
  id TEXT PRIMARY KEY,
  pack_id TEXT NOT NULL REFERENCES chat_sticker_packs(id),
  object_id TEXT NOT NULL UNIQUE REFERENCES storage_objects(id),
  label TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  created TEXT NOT NULL
);
CREATE INDEX chat_stickers_pack ON chat_stickers(pack_id,ordinal,created);
ALTER TABLE chat_messages ADD COLUMN sticker_id TEXT;
ALTER TABLE chat_group_messages ADD COLUMN sticker_id TEXT;
CREATE INDEX chat_messages_sticker ON chat_messages(sticker_id) WHERE sticker_id IS NOT NULL;
CREATE INDEX chat_group_messages_sticker ON chat_group_messages(sticker_id) WHERE sticker_id IS NOT NULL;
UPDATE app_meta SET value='42' WHERE key='schema_version';
