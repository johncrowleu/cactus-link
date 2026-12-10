ALTER TABLE sections ADD COLUMN checker_id TEXT REFERENCES employees(id);
CREATE INDEX sections_checker ON sections(checker_id,revision_id);
UPDATE app_meta SET value='19' WHERE key='schema_version';
