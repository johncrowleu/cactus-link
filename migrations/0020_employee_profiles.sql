CREATE TABLE employee_personnel (
 employee_id TEXT PRIMARY KEY REFERENCES employees(id),
 surname TEXT NOT NULL DEFAULT '',
 first_name TEXT NOT NULL DEFAULT '',
 patronymic TEXT NOT NULL DEFAULT '',
 position_title TEXT NOT NULL DEFAULT '',
 phone TEXT NOT NULL DEFAULT '',
 birthday TEXT,
 hired TEXT,
 probation_months INTEGER CHECK(probation_months BETWEEN 0 AND 24),
 probation_ends TEXT,
 deactivated TEXT
);
UPDATE app_meta SET value='20' WHERE key='schema_version';
