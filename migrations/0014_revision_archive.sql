CREATE TABLE revision_registry (
 revision_id TEXT PRIMARY KEY REFERENCES revisions(id),
 visibility TEXT NOT NULL CHECK(visibility IN('active','archived','trashed')),
 changed_at TEXT NOT NULL,
 changed_by TEXT NOT NULL REFERENCES employees(id)
);
CREATE INDEX revision_registry_visibility ON revision_registry(visibility,revision_id);
CREATE TABLE legacy_revision_catalog (
 id TEXT PRIMARY KEY,
 title TEXT NOT NULL,
 warehouse TEXT NOT NULL,
 old_status TEXT NOT NULL,
 created TEXT NOT NULL,
 closed TEXT,
 source_available INTEGER NOT NULL CHECK(source_available IN (0,1)),
 note TEXT NOT NULL DEFAULT ''
);
UPDATE app_meta SET value='14' WHERE key='schema_version';
