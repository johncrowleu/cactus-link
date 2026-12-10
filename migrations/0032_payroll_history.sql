-- Preserve snapshots of all new motivation/accrual changes; baseline for existing data.
INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json)
 SELECT lower(hex(randomblob(16))),updated_by,'payroll.motivation.baseline',employee_id,updated_at,json_object('after',json(config)) FROM payroll_motivations;
INSERT INTO audit_events(id,actor_id,event_type,entity_id,created_at,detail_json)
 SELECT lower(hex(randomblob(16))),updated_by,'payroll.calculation.baseline',employee_id,updated_at,json_object('month',month,'after',json(calculation)) FROM payroll_calculations;
CREATE TRIGGER payroll_motivation_history_insert AFTER INSERT ON payroll_motivations BEGIN
 INSERT INTO audit_events VALUES(lower(hex(randomblob(16))),NEW.updated_by,'payroll.motivation.create',NEW.employee_id,NEW.updated_at,json_object('after',json(NEW.config)));
END;
CREATE TRIGGER payroll_motivation_history_update AFTER UPDATE ON payroll_motivations WHEN OLD.config IS NOT NEW.config BEGIN
 INSERT INTO audit_events VALUES(lower(hex(randomblob(16))),NEW.updated_by,'payroll.motivation.change',NEW.employee_id,NEW.updated_at,json_object('before',json(OLD.config),'after',json(NEW.config)));
END;
CREATE TRIGGER payroll_calculation_history_insert AFTER INSERT ON payroll_calculations BEGIN
 INSERT INTO audit_events VALUES(lower(hex(randomblob(16))),NEW.updated_by,'payroll.calculation.create',NEW.employee_id,NEW.updated_at,json_object('month',NEW.month,'after',json(NEW.calculation)));
END;
CREATE TRIGGER payroll_calculation_history_update AFTER UPDATE ON payroll_calculations WHEN json_remove(OLD.calculation,'$.advance','$.payout') IS NOT json_remove(NEW.calculation,'$.advance','$.payout') BEGIN
 INSERT INTO audit_events VALUES(lower(hex(randomblob(16))),NEW.updated_by,'payroll.calculation.change',NEW.employee_id,NEW.updated_at,json_object('month',NEW.month,'before',json(OLD.calculation),'after',json(NEW.calculation)));
END;
CREATE INDEX payroll_audit_person ON audit_events(entity_id,event_type,created_at DESC);
-- A correction is an additional completed payment or an actual refund, not a rewrite of a paid salary.
CREATE TABLE payroll_adjustments (
 id TEXT PRIMARY KEY, employee_id TEXT NOT NULL REFERENCES employees(id), month TEXT NOT NULL,
 cents INTEGER NOT NULL CHECK(cents<>0 AND abs(cents)<=1000000000000),
 method TEXT NOT NULL CHECK(method IN ('cash','bank')), reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 300),
 created_at INTEGER NOT NULL, created_by TEXT NOT NULL REFERENCES employees(id)
);
CREATE INDEX payroll_adjustments_employee ON payroll_adjustments(employee_id,month,created_at,id);
CREATE TRIGGER payroll_adjustment_audit AFTER INSERT ON payroll_adjustments BEGIN
 INSERT INTO audit_events VALUES(lower(hex(randomblob(16))),NEW.created_by,'payroll.adjustment',NEW.employee_id,NEW.created_at,json_object('month',NEW.month,'id',NEW.id,'cents',NEW.cents,'method',NEW.method,'reason',NEW.reason));
END;
CREATE TRIGGER payroll_adjustment_no_update BEFORE UPDATE ON payroll_adjustments BEGIN SELECT RAISE(ABORT,'payroll_adjustment_immutable'); END;
UPDATE app_meta SET value='32' WHERE key='schema_version';
