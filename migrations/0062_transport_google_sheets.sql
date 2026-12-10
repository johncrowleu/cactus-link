-- One durable destination per driver; one owner per spreadsheet tab.
CREATE TABLE transport_sheet_links (
 employee_id TEXT PRIMARY KEY REFERENCES transport_vehicles(employee_id) ON DELETE CASCADE,
 spreadsheet_id TEXT NOT NULL, sheet_id INTEGER NOT NULL, sheet_title TEXT NOT NULL,
 from_day TEXT NOT NULL, created_at INTEGER NOT NULL,
 UNIQUE(spreadsheet_id,sheet_id)
);
CREATE TABLE transport_sheet_jobs (
 employee_id TEXT NOT NULL REFERENCES transport_sheet_links(employee_id) ON DELETE CASCADE,
 day TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 1,
 shift_dirty INTEGER NOT NULL DEFAULT 0, fuel_dirty INTEGER NOT NULL DEFAULT 0,
 due_at INTEGER NOT NULL DEFAULT 0, lease_until INTEGER NOT NULL DEFAULT 0,
 lease_token TEXT, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT NOT NULL DEFAULT '',
 last_values TEXT NOT NULL DEFAULT '{}', synced_at INTEGER,
 PRIMARY KEY(employee_id,day)
);
CREATE INDEX transport_sheet_due ON transport_sheet_jobs(due_at,lease_until) WHERE shift_dirty=1 OR fuel_dirty=1;
CREATE TRIGGER transport_sheet_link_busy BEFORE DELETE ON transport_sheet_links
WHEN EXISTS(SELECT 1 FROM transport_sheet_jobs WHERE employee_id=OLD.employee_id AND lease_until>unixepoch()*1000)
BEGIN SELECT RAISE(ABORT,'transport_sheet_busy'); END;
CREATE TRIGGER transport_sheet_shift_insert AFTER INSERT ON transport_shifts BEGIN
 INSERT INTO transport_sheet_jobs(employee_id,day,shift_dirty)
 SELECT NEW.employee_id,NEW.day,1 FROM transport_sheet_links WHERE employee_id=NEW.employee_id AND NEW.day>=from_day
 ON CONFLICT(employee_id,day) DO UPDATE SET generation=generation+1,shift_dirty=1,due_at=0,attempts=0,last_error='';
END;
CREATE TRIGGER transport_sheet_shift_update AFTER UPDATE OF start_km,end_km ON transport_shifts BEGIN
 INSERT INTO transport_sheet_jobs(employee_id,day,shift_dirty)
 SELECT NEW.employee_id,NEW.day,1 FROM transport_sheet_links WHERE employee_id=NEW.employee_id AND NEW.day>=from_day
 ON CONFLICT(employee_id,day) DO UPDATE SET generation=generation+1,shift_dirty=1,due_at=0,attempts=0,last_error='';
END;
CREATE TRIGGER transport_sheet_fuel_insert AFTER INSERT ON transport_fuel BEGIN
 INSERT INTO transport_sheet_jobs(employee_id,day,fuel_dirty)
 SELECT NEW.employee_id,NEW.day,1 FROM transport_sheet_links WHERE employee_id=NEW.employee_id AND NEW.day>=from_day
 ON CONFLICT(employee_id,day) DO UPDATE SET generation=generation+1,fuel_dirty=1,due_at=0,attempts=0,last_error='';
END;
CREATE TRIGGER transport_sheet_fuel_update AFTER UPDATE OF liters_ml,amount_cents ON transport_fuel BEGIN
 INSERT INTO transport_sheet_jobs(employee_id,day,fuel_dirty)
 SELECT NEW.employee_id,NEW.day,1 FROM transport_sheet_links WHERE employee_id=NEW.employee_id AND NEW.day>=from_day
 ON CONFLICT(employee_id,day) DO UPDATE SET generation=generation+1,fuel_dirty=1,due_at=0,attempts=0,last_error='';
END;
