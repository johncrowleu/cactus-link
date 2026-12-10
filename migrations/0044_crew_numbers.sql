-- Display identifiers for revision crews. The two count rounds remain independent of these labels.
ALTER TABLE revision_preparation ADD COLUMN crew_numbers_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(crew_numbers_json));
