-- Effective-dated department membership, two-sided transfers and synchronized drafts.
CREATE TABLE employee_department_periods (
 employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 department_id TEXT REFERENCES departments(id),
 starts TEXT NOT NULL,
 ends TEXT,
 PRIMARY KEY(employee_id,starts),
 CHECK(ends IS NULL OR ends>starts)
);
CREATE INDEX employee_period_department ON employee_department_periods(department_id,starts,ends);
CREATE INDEX employee_period_day ON employee_department_periods(employee_id,starts,ends);
INSERT INTO employee_department_periods(employee_id,department_id,starts,ends)
 SELECT id,department_id,'2000-01-01',NULL FROM employees WHERE 1
 ON CONFLICT(employee_id,starts) DO NOTHING;
CREATE TABLE employee_transfer_requests (
 id TEXT PRIMARY KEY,
 employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 from_department_id TEXT REFERENCES departments(id),
 to_department_id TEXT NOT NULL REFERENCES departments(id),
 effective_day TEXT NOT NULL,
 direction TEXT NOT NULL CHECK(direction IN('outgoing','incoming')),
 requested_by TEXT NOT NULL REFERENCES employees(id),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','accepted','declined','cancelled','completed')),
 created_at INTEGER NOT NULL,
 decided_at INTEGER,
 decided_by TEXT REFERENCES employees(id)
);
CREATE INDEX employee_transfer_approver ON employee_transfer_requests(status,to_department_id,from_department_id);
CREATE INDEX employee_transfer_employee ON employee_transfer_requests(employee_id,status,effective_day);
CREATE TABLE workspace_events (
 key TEXT PRIMARY KEY,
 employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 destination TEXT NOT NULL,
 created_at TEXT NOT NULL,
 category TEXT NOT NULL DEFAULT 'other'
);
CREATE INDEX workspace_events_feed ON workspace_events(employee_id,created_at);
CREATE TABLE chat_drafts (
 employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 destination_key TEXT NOT NULL,
 content TEXT NOT NULL DEFAULT '',
 updated_at INTEGER NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(employee_id,destination_key)
);
CREATE TABLE inventory_price_values (
 type_key TEXT NOT NULL,
 type_name TEXT NOT NULL,
 product_key TEXT NOT NULL,
 name TEXT NOT NULL,
 variant TEXT NOT NULL,
 cents INTEGER NOT NULL CHECK(cents BETWEEN 0 AND 1000000000),
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(type_key,product_key)
);
CREATE INDEX inventory_price_product ON inventory_price_values(product_key);
-- Additive migration: the manual test environment remains schema baseline 57.
UPDATE app_meta SET value='57' WHERE key='schema_version';

CREATE TRIGGER employee_department_periods_bootstrap
AFTER INSERT ON employees
WHEN NOT EXISTS(SELECT 1 FROM employee_department_periods WHERE employee_id=NEW.id)
BEGIN
 INSERT INTO employee_department_periods(employee_id,department_id,starts,ends)
 VALUES(NEW.id,NEW.department_id,'2000-01-01',NULL);
END;
