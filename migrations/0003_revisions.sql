CREATE TABLE revisions (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, warehouse TEXT NOT NULL, owner TEXT NOT NULL REFERENCES employees(id),
  state TEXT NOT NULL CHECK(state IN ('draft','active','closed')), ruleset INTEGER NOT NULL DEFAULT 1, created TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE sections (
  id TEXT PRIMARY KEY, revision_id TEXT NOT NULL REFERENCES revisions(id), number INTEGER NOT NULL,
  worker_1 TEXT REFERENCES employees(id), worker_2 TEXT REFERENCES employees(id), version INTEGER NOT NULL DEFAULT 1,
  stage TEXT NOT NULL DEFAULT 'count' CHECK(stage IN ('count','check','arb','done')), UNIQUE(revision_id,number)
);
--> statement-breakpoint
CREATE TABLE positions (
  id TEXT PRIMARY KEY, section_id TEXT NOT NULL REFERENCES sections(id), sku TEXT NOT NULL,
  name TEXT NOT NULL, variant TEXT NOT NULL, address TEXT NOT NULL, expected INTEGER NOT NULL CHECK(expected>=0)
);
--> statement-breakpoint
CREATE TABLE drafts (
  section_id TEXT NOT NULL REFERENCES sections(id), slot TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)),
  version INTEGER NOT NULL, PRIMARY KEY(section_id,slot)
);
--> statement-breakpoint
CREATE TABLE submissions (
  section_id TEXT NOT NULL REFERENCES sections(id), slot TEXT NOT NULL CHECK(slot IN ('first','second','check','arb')),
  user_id TEXT NOT NULL REFERENCES employees(id), payload TEXT NOT NULL CHECK(json_valid(payload)), created TEXT NOT NULL,
  PRIMARY KEY(section_id,slot)
);
--> statement-breakpoint
CREATE TABLE revision_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, revision_id TEXT NOT NULL REFERENCES revisions(id),
  section_id TEXT REFERENCES sections(id), user_id TEXT REFERENCES employees(id), action TEXT NOT NULL, detail TEXT NOT NULL, at TEXT NOT NULL
);
--> statement-breakpoint

--> statement-breakpoint

--> statement-breakpoint
CREATE INDEX section_revision ON sections(revision_id);
--> statement-breakpoint
CREATE INDEX positions_section ON positions(section_id);
--> statement-breakpoint
CREATE INDEX events_revision ON revision_events(revision_id,seq);
--> statement-breakpoint
