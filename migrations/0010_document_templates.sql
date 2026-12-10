ALTER TABLE employees ADD COLUMN position_genitive TEXT NOT NULL DEFAULT '';
CREATE TABLE document_templates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL UNIQUE CHECK(kind IN ('vacation','transfer','dayoff','dismissal','advance','position_transfer')),
  active INTEGER NOT NULL CHECK(active IN (0,1)),
  fields_json TEXT NOT NULL CHECK(json_valid(fields_json)),
  layout_json TEXT NOT NULL CHECK(json_valid(layout_json)),
  docx BLOB NOT NULL,
  pdf_base BLOB NOT NULL
);
CREATE TABLE document_fonts (
  id TEXT PRIMARY KEY,
  data BLOB NOT NULL
);
UPDATE app_meta SET value='10' WHERE key='schema_version';
