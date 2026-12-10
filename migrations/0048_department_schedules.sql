-- Additive scheduling history; schema 46.
CREATE TABLE department_schedules (
 department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
 effective_day TEXT NOT NULL,
 work_days INTEGER NOT NULL CHECK(work_days BETWEEN 1 AND 366),
 rest_days INTEGER NOT NULL CHECK(rest_days BETWEEN 0 AND 366),
 shift_minutes INTEGER NOT NULL CHECK(shift_minutes BETWEEN 1 AND 1440),
 PRIMARY KEY(department_id,effective_day)
);
-- The check is inside the write transaction so closing a month cannot race an edit.
CREATE TRIGGER department_schedule_guard_insert BEFORE INSERT ON department_schedules
WHEN EXISTS(SELECT 1 FROM time_month_state WHERE locked=1 AND month>=substr(NEW.effective_day,1,7))
 OR EXISTS(SELECT 1 FROM payroll_payments p JOIN employees e ON e.id=p.employee_id WHERE e.department_id=NEW.department_id AND p.salary_at IS NOT NULL AND p.month>=substr(NEW.effective_day,1,7))
BEGIN SELECT RAISE(ABORT,'schedule_locked'); END;
CREATE TRIGGER department_schedule_guard_update BEFORE UPDATE ON department_schedules
WHEN EXISTS(SELECT 1 FROM time_month_state WHERE locked=1 AND month>=substr(NEW.effective_day,1,7))
 OR EXISTS(SELECT 1 FROM payroll_payments p JOIN employees e ON e.id=p.employee_id WHERE e.department_id=NEW.department_id AND p.salary_at IS NOT NULL AND p.month>=substr(NEW.effective_day,1,7))
BEGIN SELECT RAISE(ABORT,'schedule_locked'); END;
-- Keep the department used for each closed month, even if the employee transfers later.
CREATE TABLE employee_schedule_months (
 employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 month TEXT NOT NULL,
 department_id TEXT,
 PRIMARY KEY(employee_id,month)
);
INSERT INTO employee_schedule_months(employee_id,month,department_id)
 SELECT e.id,m.month,e.department_id FROM employees e CROSS JOIN time_month_state m WHERE m.locked=1;
INSERT OR IGNORE INTO employee_schedule_months(employee_id,month,department_id)
 SELECT e.id,p.month,e.department_id FROM payroll_payments p JOIN employees e ON e.id=p.employee_id WHERE p.salary_at IS NOT NULL;
CREATE TRIGGER employee_schedule_month_lock_insert AFTER INSERT ON time_month_state WHEN NEW.locked=1
BEGIN INSERT OR IGNORE INTO employee_schedule_months SELECT id,NEW.month,department_id FROM employees; END;
CREATE TRIGGER employee_schedule_month_lock_update AFTER UPDATE OF locked ON time_month_state WHEN NEW.locked=1
BEGIN INSERT OR IGNORE INTO employee_schedule_months SELECT id,NEW.month,department_id FROM employees; END;
CREATE TRIGGER employee_schedule_month_unlock AFTER UPDATE OF locked ON time_month_state WHEN NEW.locked=0
BEGIN DELETE FROM employee_schedule_months WHERE month=NEW.month AND NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.employee_id=employee_schedule_months.employee_id AND p.month=NEW.month AND p.salary_at IS NOT NULL); END;
CREATE TRIGGER department_schedule_guard_paid_insert BEFORE INSERT ON department_schedules
WHEN EXISTS(SELECT 1 FROM employee_schedule_months s JOIN payroll_payments p USING(employee_id,month) WHERE s.department_id=NEW.department_id AND p.salary_at IS NOT NULL AND p.month>=substr(NEW.effective_day,1,7))
BEGIN SELECT RAISE(ABORT,'schedule_locked'); END;
CREATE TRIGGER department_schedule_guard_paid_update BEFORE UPDATE ON department_schedules
WHEN EXISTS(SELECT 1 FROM employee_schedule_months s JOIN payroll_payments p USING(employee_id,month) WHERE s.department_id=NEW.department_id AND p.salary_at IS NOT NULL AND p.month>=substr(NEW.effective_day,1,7))
BEGIN SELECT RAISE(ABORT,'schedule_locked'); END;
UPDATE app_meta SET value='46' WHERE key='schema_version';
