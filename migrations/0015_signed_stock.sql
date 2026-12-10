CREATE TABLE positions_signed (
  id TEXT PRIMARY KEY, section_id TEXT NOT NULL REFERENCES sections(id), sku TEXT NOT NULL,
  name TEXT NOT NULL, variant TEXT NOT NULL, address TEXT NOT NULL,
  expected INTEGER NOT NULL CHECK(expected BETWEEN -1000000000000 AND 1000000000000)
);
--> statement-breakpoint
INSERT INTO positions_signed SELECT * FROM positions ORDER BY rowid;
--> statement-breakpoint
DROP TABLE positions;
--> statement-breakpoint
ALTER TABLE positions_signed RENAME TO positions;
--> statement-breakpoint
CREATE INDEX positions_section ON positions(section_id);
--> statement-breakpoint
UPDATE app_meta SET value='15' WHERE key='schema_version';
