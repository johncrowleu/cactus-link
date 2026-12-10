-- Payment splits in integer kopecks. Existing accruals are not marked as paid.
CREATE TABLE payroll_payments (
 employee_id TEXT NOT NULL REFERENCES employees(id), month TEXT NOT NULL,
 gross_cents INTEGER NOT NULL CHECK(gross_cents>=0),
 advance_cash INTEGER NOT NULL CHECK(advance_cash>=0), advance_bank INTEGER NOT NULL CHECK(advance_bank>=0),
 salary_cash INTEGER NOT NULL CHECK(salary_cash>=0), salary_bank INTEGER NOT NULL CHECK(salary_bank>=0),
 advance_at INTEGER, advance_by TEXT REFERENCES employees(id), salary_at INTEGER, salary_by TEXT REFERENCES employees(id),
 version TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL REFERENCES employees(id), correction_reason TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(employee_id,month), CHECK(gross_cents=advance_cash+advance_bank+salary_cash+salary_bank),
 CHECK((advance_at IS NULL)=(advance_by IS NULL)), CHECK((salary_at IS NULL)=(salary_by IS NULL)),
 CHECK(salary_at IS NULL OR advance_at IS NOT NULL)
);
CREATE INDEX payroll_payments_month ON payroll_payments(month,employee_id);
-- Keep every existing salary reader/report synchronized with the split.
CREATE TRIGGER payroll_payment_sync_insert AFTER INSERT ON payroll_payments BEGIN
 UPDATE salary_history SET advance_cents=NEW.advance_cash+NEW.advance_bank,payout_cents=NEW.salary_cash+NEW.salary_bank WHERE employee_id=NEW.employee_id AND month=NEW.month AND cents=NEW.gross_cents;
 UPDATE payroll_calculations SET calculation=json_set(calculation,'$.advance',NEW.advance_cash+NEW.advance_bank,'$.payout',NEW.salary_cash+NEW.salary_bank) WHERE employee_id=NEW.employee_id AND month=NEW.month AND json_extract(calculation,'$.gross')=NEW.gross_cents;
 INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) VALUES(lower(hex(randomblob(16))),NEW.updated_by,'payroll.payment.plan',NEW.employee_id,NEW.updated_at,json_object('month',NEW.month,'gross',NEW.gross_cents,'advanceCash',NEW.advance_cash,'advanceBank',NEW.advance_bank,'salaryCash',NEW.salary_cash,'salaryBank',NEW.salary_bank));
END;
CREATE TRIGGER payroll_payment_sync_update AFTER UPDATE ON payroll_payments BEGIN
 UPDATE salary_history SET advance_cents=NEW.advance_cash+NEW.advance_bank,payout_cents=NEW.salary_cash+NEW.salary_bank WHERE employee_id=NEW.employee_id AND month=NEW.month AND cents=NEW.gross_cents;
 UPDATE payroll_calculations SET calculation=json_set(calculation,'$.advance',NEW.advance_cash+NEW.advance_bank,'$.payout',NEW.salary_cash+NEW.salary_bank) WHERE employee_id=NEW.employee_id AND month=NEW.month AND json_extract(calculation,'$.gross')=NEW.gross_cents;
 INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) VALUES(lower(hex(randomblob(16))),NEW.updated_by,CASE WHEN NEW.salary_at IS NULL AND OLD.salary_at IS NOT NULL OR NEW.advance_at IS NULL AND OLD.advance_at IS NOT NULL THEN 'payroll.payment.reopen' WHEN NEW.salary_at IS NOT NULL AND OLD.salary_at IS NULL THEN 'payroll.payment.salary' WHEN NEW.advance_at IS NOT NULL AND OLD.advance_at IS NULL THEN 'payroll.payment.advance' ELSE 'payroll.payment.plan' END,NEW.employee_id,NEW.updated_at,json_object('month',NEW.month,'reason',NEW.correction_reason,'before',json_object('gross',OLD.gross_cents,'advanceCash',OLD.advance_cash,'advanceBank',OLD.advance_bank,'salaryCash',OLD.salary_cash,'salaryBank',OLD.salary_bank,'advanceAt',OLD.advance_at,'salaryAt',OLD.salary_at),'after',json_object('gross',NEW.gross_cents,'advanceCash',NEW.advance_cash,'advanceBank',NEW.advance_bank,'salaryCash',NEW.salary_cash,'salaryBank',NEW.salary_bank,'advanceAt',NEW.advance_at,'salaryAt',NEW.salary_at)));
END;
CREATE TRIGGER payroll_payment_reset_audit AFTER DELETE ON payroll_payments BEGIN
 INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) VALUES(lower(hex(randomblob(16))),OLD.updated_by,'payroll.payment.reset',OLD.employee_id,OLD.updated_at,json_object('month',OLD.month,'gross',OLD.gross_cents,'advanceCash',OLD.advance_cash,'advanceBank',OLD.advance_bank,'salaryCash',OLD.salary_cash,'salaryBank',OLD.salary_bank));
END;
CREATE TABLE accountable_entries (
 id TEXT PRIMARY KEY, employee_id TEXT NOT NULL REFERENCES employees(id), day TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN('income','expense')), cents INTEGER NOT NULL CHECK(cents>0 AND cents<=100000000000),
 comment TEXT NOT NULL CHECK(length(comment) BETWEEN 1 AND 500), created_at INTEGER NOT NULL, created_by TEXT NOT NULL REFERENCES employees(id),
 reversal_of TEXT UNIQUE REFERENCES accountable_entries(id)
);
CREATE INDEX accountable_employee_day ON accountable_entries(employee_id,day DESC,created_at DESC,id DESC);
CREATE TRIGGER accountable_audit AFTER INSERT ON accountable_entries BEGIN
 INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json) VALUES(lower(hex(randomblob(16))),NEW.created_by,'accountable.'||NEW.kind,NEW.employee_id,NEW.created_at,json_object('id',NEW.id,'day',NEW.day,'cents',NEW.cents,'reversalOf',NEW.reversal_of));
END;
UPDATE app_meta SET value='24' WHERE key='schema_version';
