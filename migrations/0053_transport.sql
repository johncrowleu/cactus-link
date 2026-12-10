-- A personal vehicle belongs to one employee; its absolute odometer is never a payroll fact.
CREATE TABLE transport_vehicles (
 employee_id TEXT PRIMARY KEY REFERENCES employees(id), name TEXT NOT NULL,
 active_from TEXT NOT NULL,
 fact_key TEXT NOT NULL CHECK(json_valid(fact_key) AND json_type(fact_key)='array'),
 last_odometer INTEGER CHECK(last_odometer BETWEEN 0 AND 100000000),
 oil_date TEXT, oil_odometer INTEGER CHECK(oil_odometer BETWEEN 0 AND 100000000),
 oil_interval INTEGER NOT NULL CHECK(oil_interval BETWEEN 1 AND 100000),
 CHECK((oil_date IS NULL)=(oil_odometer IS NULL))
);
CREATE TABLE transport_shifts (
 id TEXT PRIMARY KEY, employee_id TEXT NOT NULL REFERENCES transport_vehicles(employee_id),
 day TEXT NOT NULL, start_km INTEGER NOT NULL CHECK(start_km BETWEEN 0 AND 100000000),
 end_km INTEGER CHECK(end_km BETWEEN start_km AND 100000000),
 start_photo TEXT NOT NULL UNIQUE REFERENCES storage_objects(id),
 car_photo TEXT NOT NULL UNIQUE REFERENCES storage_objects(id),
 end_photo TEXT UNIQUE REFERENCES storage_objects(id),
 started_at INTEGER NOT NULL, ended_at INTEGER,
 fact_key TEXT NOT NULL,
 UNIQUE(employee_id,day), CHECK(start_photo<>car_photo),
 CHECK((end_km IS NULL)=(end_photo IS NULL) AND (end_km IS NULL)=(ended_at IS NULL)),
 CHECK(end_photo IS NULL OR (end_photo<>start_photo AND end_photo<>car_photo))
);
CREATE UNIQUE INDEX transport_one_open ON transport_shifts(employee_id) WHERE ended_at IS NULL;
CREATE INDEX transport_day ON transport_shifts(day,employee_id);
CREATE INDEX transport_oil_lookup ON transport_vehicles(last_odometer,oil_odometer);
CREATE TRIGGER transport_start_guard BEFORE INSERT ON transport_shifts BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM transport_vehicles v WHERE v.employee_id=NEW.employee_id AND v.fact_key=NEW.fact_key AND (v.last_odometer IS NULL OR v.last_odometer<=NEW.start_km)) THEN RAISE(ABORT,'transport_odometer') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM payroll_payments p WHERE p.employee_id=NEW.employee_id AND p.month=substr(NEW.day,1,7) AND p.salary_at IS NOT NULL) THEN RAISE(ABORT,'transport_paid') END;
 SELECT CASE WHEN (SELECT count(*) FROM storage_objects o WHERE o.id IN (NEW.start_photo,NEW.car_photo) AND o.owner_id=NEW.employee_id AND o.state='ready' AND o.filename LIKE 'transport-photo-%')<>2 OR EXISTS(SELECT 1 FROM transport_shifts s WHERE s.start_photo IN(NEW.start_photo,NEW.car_photo) OR s.car_photo IN(NEW.start_photo,NEW.car_photo) OR s.end_photo IN(NEW.start_photo,NEW.car_photo)) THEN RAISE(ABORT,'transport_photo') END;
END;
CREATE TRIGGER transport_start AFTER INSERT ON transport_shifts BEGIN
 UPDATE transport_vehicles SET last_odometer=NEW.start_km WHERE employee_id=NEW.employee_id;
END;
CREATE TRIGGER transport_finish_guard BEFORE UPDATE OF end_km ON transport_shifts BEGIN
 SELECT CASE WHEN OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL OR NEW.end_km<OLD.start_km OR NOT EXISTS(SELECT 1 FROM transport_vehicles v WHERE v.employee_id=NEW.employee_id AND v.fact_key=NEW.fact_key AND v.last_odometer<=NEW.end_km) THEN RAISE(ABORT,'transport_odometer') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM payroll_payments p WHERE p.employee_id=NEW.employee_id AND p.month=substr(NEW.day,1,7) AND p.salary_at IS NOT NULL) THEN RAISE(ABORT,'transport_paid') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM storage_objects o WHERE o.id=NEW.end_photo AND o.owner_id=NEW.employee_id AND o.state='ready' AND o.filename LIKE 'transport-photo-%') OR EXISTS(SELECT 1 FROM transport_shifts s WHERE s.start_photo=NEW.end_photo OR s.car_photo=NEW.end_photo OR s.end_photo=NEW.end_photo) THEN RAISE(ABORT,'transport_photo') END;
 -- Never silently overwrite a manually entered amount on the first automatic shift.
 SELECT CASE WHEN EXISTS(SELECT 1 FROM payroll_month_facts f,json_each(f.facts) j WHERE f.employee_id=NEW.employee_id AND f.month=substr(NEW.day,1,7) AND j.key=NEW.fact_key AND json_extract(j.value,'$.value') IS NOT NULL AND coalesce(json_extract(j.value,'$.source'),'')<>'transport') THEN RAISE(ABORT,'transport_manual_fact') END;
END;
CREATE TRIGGER transport_finish AFTER UPDATE OF end_km ON transport_shifts BEGIN
 UPDATE transport_vehicles SET last_odometer=NEW.end_km WHERE employee_id=NEW.employee_id;
 INSERT INTO payroll_month_facts(employee_id,month,facts,updated_at,updated_by)
 VALUES(NEW.employee_id,substr(NEW.day,1,7),json_object(NEW.fact_key,json_object('value',(SELECT coalesce(sum(end_km-start_km),0) FROM transport_shifts WHERE employee_id=NEW.employee_id AND day>=substr(NEW.day,1,7)||'-01' AND day<=substr(NEW.day,1,7)||'-31' AND ended_at IS NOT NULL),'comment','Рабочий пробег: закрытые смены транспорта','scope','individual','source','transport')),NEW.ended_at,NEW.employee_id)
 ON CONFLICT(employee_id,month) DO UPDATE SET facts=json_patch(payroll_month_facts.facts,excluded.facts),updated_at=max(payroll_month_facts.updated_at+1,excluded.updated_at),updated_by=excluded.updated_by;
END;
UPDATE app_meta SET value='51' WHERE key='schema_version';
