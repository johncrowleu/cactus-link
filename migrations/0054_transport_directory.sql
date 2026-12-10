-- Directory metadata is independent of mileage and payroll records.
ALTER TABLE transport_vehicles ADD COLUMN department_id TEXT REFERENCES departments(id);
ALTER TABLE transport_vehicles ADD COLUMN plate TEXT NOT NULL DEFAULT '' CHECK(length(plate)<=24);
ALTER TABLE transport_vehicles ADD COLUMN payload_kg REAL CHECK(payload_kg>0 AND payload_kg<=100000);
ALTER TABLE transport_vehicles ADD COLUMN volume_m3 REAL CHECK(volume_m3>0 AND volume_m3<=1000);
UPDATE transport_vehicles SET department_id=(SELECT department_id FROM employees WHERE id=transport_vehicles.employee_id);
CREATE INDEX transport_vehicle_department ON transport_vehicles(department_id);
UPDATE app_meta SET value='52' WHERE key='schema_version';
