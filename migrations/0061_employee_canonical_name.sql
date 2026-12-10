-- Canonical display name: existing personnel details take precedence over a login.
-- Keep account usernames, employee identifiers and historical records unchanged.
UPDATE employees SET display_name=(SELECT trim(trim(p.surname)||' '||trim(p.first_name)||' '||trim(p.patronymic)) FROM employee_personnel p WHERE p.employee_id=employees.id)
WHERE EXISTS(SELECT 1 FROM employee_personnel p WHERE p.employee_id=employees.id AND trim(p.surname)<>'' AND trim(p.first_name)<>'');
CREATE TRIGGER employee_name_from_personnel_insert AFTER INSERT ON employee_personnel
WHEN trim(NEW.surname)<>'' AND trim(NEW.first_name)<>''
BEGIN
 UPDATE employees SET display_name=trim(trim(NEW.surname)||' '||trim(NEW.first_name)||' '||trim(NEW.patronymic)) WHERE id=NEW.employee_id AND display_name<>trim(trim(NEW.surname)||' '||trim(NEW.first_name)||' '||trim(NEW.patronymic));
END;
CREATE TRIGGER employee_name_from_personnel_update AFTER UPDATE OF surname,first_name,patronymic ON employee_personnel
WHEN trim(NEW.surname)<>'' AND trim(NEW.first_name)<>''
BEGIN
 UPDATE employees SET display_name=trim(trim(NEW.surname)||' '||trim(NEW.first_name)||' '||trim(NEW.patronymic)) WHERE id=NEW.employee_id AND display_name<>trim(trim(NEW.surname)||' '||trim(NEW.first_name)||' '||trim(NEW.patronymic));
END;
CREATE TRIGGER employee_name_canonical_guard AFTER UPDATE OF display_name ON employees
WHEN EXISTS(SELECT 1 FROM employee_personnel p WHERE p.employee_id=NEW.id AND trim(p.surname)<>'' AND trim(p.first_name)<>'' AND NEW.display_name<>trim(trim(p.surname)||' '||trim(p.first_name)||' '||trim(p.patronymic)))
BEGIN
 UPDATE employees SET display_name=(SELECT trim(trim(p.surname)||' '||trim(p.first_name)||' '||trim(p.patronymic)) FROM employee_personnel p WHERE p.employee_id=NEW.id) WHERE id=NEW.id;
END;
