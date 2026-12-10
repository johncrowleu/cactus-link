CREATE TABLE payroll_templates (
 id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, config TEXT NOT NULL CHECK(json_valid(config)), updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL
);
CREATE TABLE payroll_input_drafts (
 employee_id TEXT NOT NULL REFERENCES employees(id), month TEXT NOT NULL, calculation TEXT NOT NULL CHECK(json_valid(calculation)), updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL, PRIMARY KEY(employee_id,month)
);
UPDATE app_meta SET value='40' WHERE key='schema_version';
