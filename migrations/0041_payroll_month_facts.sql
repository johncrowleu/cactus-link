CREATE TABLE payroll_month_facts (
 employee_id TEXT NOT NULL REFERENCES employees(id), month TEXT NOT NULL,
 facts TEXT NOT NULL CHECK(json_valid(facts) AND json_type(facts)='object'),
 updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL,
 PRIMARY KEY(employee_id,month)
);
CREATE INDEX payroll_month_facts_month ON payroll_month_facts(month,employee_id);
UPDATE app_meta SET value='41' WHERE key='schema_version';
