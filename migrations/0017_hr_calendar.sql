ALTER TABLE time_entries ADD COLUMN mark TEXT NOT NULL DEFAULT '' CHECK(mark IN ('','Б','К','О','ОТ'));
ALTER TABLE salary_history ADD COLUMN advance_cents INTEGER;
ALTER TABLE salary_history ADD COLUMN payout_cents INTEGER;
CREATE TABLE time_month_state (
 month TEXT PRIMARY KEY, locked INTEGER NOT NULL CHECK(locked IN (0,1)),
 by_id TEXT NOT NULL REFERENCES employees(id), updated_at INTEGER NOT NULL
);
UPDATE app_meta SET value='17' WHERE key='schema_version';
