CREATE TABLE play_matches (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, creator_id TEXT NOT NULL REFERENCES employees(id),
 members_json TEXT NOT NULL CHECK(json_valid(members_json)), accepted_json TEXT NOT NULL CHECK(json_valid(accepted_json)),
 state_json TEXT NOT NULL CHECK(json_valid(state_json)), status TEXT NOT NULL CHECK(status IN ('waiting','playing','finished','declined')),
 version INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL
);
CREATE INDEX play_matches_updated ON play_matches(updated_at DESC);
CREATE TABLE play_messages (id TEXT PRIMARY KEY, match_id TEXT NOT NULL REFERENCES play_matches(id) ON DELETE CASCADE, sender_id TEXT NOT NULL REFERENCES employees(id), message TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX play_messages_match ON play_messages(match_id,created_at);
