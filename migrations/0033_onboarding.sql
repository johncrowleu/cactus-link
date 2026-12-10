CREATE TABLE onboarding_progress (
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  guide_version INTEGER NOT NULL CHECK(guide_version > 0),
  status TEXT NOT NULL CHECK(status IN ('skipped','completed')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(employee_id, guide_version)
);
UPDATE app_meta SET value='33' WHERE key='schema_version';
