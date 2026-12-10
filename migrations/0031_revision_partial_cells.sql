-- Allow spreadsheet-style entry in any order, without treating missing quantity as zero.
ALTER TABLE revision_input_rows ADD COLUMN expected_missing INTEGER NOT NULL DEFAULT 0 CHECK(expected_missing IN(0,1));
UPDATE app_meta SET value='31' WHERE key='schema_version';
