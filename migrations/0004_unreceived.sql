CREATE TABLE unreceived_config (
  revision_id TEXT PRIMARY KEY REFERENCES revisions(id),
  reasons TEXT NOT NULL CHECK(json_valid(reasons)),
  statuses TEXT NOT NULL CHECK(json_valid(statuses))
);
--> statement-breakpoint
CREATE TABLE unreceived_forms (
  revision_id TEXT NOT NULL REFERENCES revisions(id),
  participant TEXT NOT NULL REFERENCES employees(id),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  created TEXT NOT NULL,
  PRIMARY KEY(revision_id,participant)
);
--> statement-breakpoint
CREATE TABLE unreceived_control (
  revision_id TEXT NOT NULL REFERENCES revisions(id),
  number INTEGER NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('check','arb')),
  author TEXT NOT NULL REFERENCES employees(id),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  created TEXT NOT NULL,
  PRIMARY KEY(revision_id,number,stage)
);
