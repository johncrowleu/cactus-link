-- Shared warehouse plans; the creator is always an editor. ACL updates bump version.
CREATE TABLE warehouse_space_projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES employees(id),
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'warehouse' CHECK(kind IN ('warehouse','template')),
  state_json TEXT NOT NULL CHECK(json_valid(state_json)),
  editors_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(editors_json)),
  summary_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(summary_json)),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL REFERENCES employees(id)
);
CREATE INDEX warehouse_space_updated ON warehouse_space_projects(updated_at DESC);
