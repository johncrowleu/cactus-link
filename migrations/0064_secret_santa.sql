-- A single immutable draw per game. Never expose the assignments through a list API.
CREATE TABLE secret_santa_games (
 id TEXT PRIMARY KEY,
 creator_id TEXT NOT NULL REFERENCES employees(id),
 title TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 members_json TEXT NOT NULL CHECK(json_valid(members_json) AND json_type(members_json)='array'),
 assignments_json TEXT NOT NULL CHECK(json_valid(assignments_json) AND json_type(assignments_json)='array'),
 closed_at INTEGER
);
CREATE INDEX secret_santa_creator ON secret_santa_games(creator_id,created_at DESC);
