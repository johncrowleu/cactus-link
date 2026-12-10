CREATE TABLE time_entries (
  employee_id TEXT NOT NULL REFERENCES employees(id),
  day TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK(minutes BETWEEN 0 AND 1440),
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(employee_id,day)
);
CREATE INDEX time_period ON time_entries(day,employee_id);
CREATE TABLE salary_history (
  employee_id TEXT NOT NULL REFERENCES employees(id),
  month TEXT NOT NULL,
  cents INTEGER NOT NULL,
  PRIMARY KEY(employee_id,month)
);
CREATE INDEX salary_period ON salary_history(month,employee_id);
CREATE TABLE vacations (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL REFERENCES employees(id),
  starts TEXT NOT NULL,
  ends TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN('requested','approved','declined','cancelled')),
  created_at INTEGER NOT NULL,
  decision_at INTEGER,
  decision_by TEXT REFERENCES employees(id),
  CHECK(starts<=ends)
);
CREATE INDEX vacation_employee ON vacations(employee_id,starts);
CREATE INDEX vacation_date ON vacations(starts,ends);
UPDATE app_meta SET value='7' WHERE key='schema_version';
