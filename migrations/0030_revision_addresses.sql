ALTER TABLE revision_preparation ADD COLUMN address_enabled INTEGER NOT NULL DEFAULT 0 CHECK(address_enabled IN (0,1));
ALTER TABLE revision_preparation ADD COLUMN department_id TEXT REFERENCES departments(id);
ALTER TABLE revision_input_rows ADD COLUMN address TEXT NOT NULL DEFAULT '';
ALTER TABLE revision_final_rows ADD COLUMN address TEXT NOT NULL DEFAULT '';
UPDATE app_meta SET value='30' WHERE key='schema_version';
