-- CACTUS LINK 26.11.36: additive HR registry and document workflow.
CREATE TABLE document_templates_next (
 id TEXT PRIMARY KEY,
 title TEXT NOT NULL,
 kind TEXT NOT NULL,
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 fields_json TEXT NOT NULL CHECK(json_valid(fields_json)),
 layout_json TEXT NOT NULL CHECK(json_valid(layout_json)),
 docx BLOB NOT NULL,
 pdf_base BLOB NOT NULL,
 body_text TEXT NOT NULL DEFAULT '',
 updated_at INTEGER,
 updated_by TEXT REFERENCES employees(id)
);
INSERT INTO document_templates_next(id,title,kind,active,fields_json,layout_json,docx,pdf_base)
 SELECT id,title,kind,active,fields_json,layout_json,docx,pdf_base FROM document_templates;
DROP TABLE document_templates;
ALTER TABLE document_templates_next RENAME TO document_templates;
INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base,body_text) VALUES
 ('hr-hire','Заявление о приёме на работу','hire',1,'["ФИО","ДОЛЖНОСТЬ","ОТДЕЛ","ДАТА_ПРИЕМА"]','[]',X'',X'','Владельцу компании
{РУКОВОДИТЕЛЬ_КОРОТКО}
от {ФИО}

ЗАЯВЛЕНИЕ О ПРИЁМЕ НА РАБОТУ

Прошу принять меня на работу на должность {ДОЛЖНОСТЬ} в подразделение «{ОТДЕЛ}» с {ДАТА_ПРИЕМА}.

Дата: {ДАТА_ДОКУМЕНТА}
Подпись: __________________ / {ФИО_КОРОТКОЕ} /'),
 ('hr-memo','Служебная записка','memo',1,'["ФИО","ДОЛЖНОСТЬ","ОТДЕЛ","ТЕМА","ТЕКСТ"]','[]',X'',X'','Владельцу компании
{РУКОВОДИТЕЛЬ_КОРОТКО}
от {ФИО}, {ДОЛЖНОСТЬ}
Подразделение: {ОТДЕЛ}

СЛУЖЕБНАЯ ЗАПИСКА
Тема: {ТЕМА}

{ТЕКСТ}

Дата: {ДАТА_ДОКУМЕНТА}
Подпись: __________________ / {ФИО_КОРОТКОЕ} /'),
 ('hr-explanation','Объяснительная записка','explanation',1,'["ФИО","ДОЛЖНОСТЬ","ОТДЕЛ","ДАТА_СОБЫТИЯ","ТЕКСТ"]','[]',X'',X'','Владельцу компании
{РУКОВОДИТЕЛЬ_КОРОТКО}
от {ФИО}, {ДОЛЖНОСТЬ}
Подразделение: {ОТДЕЛ}

ОБЪЯСНИТЕЛЬНАЯ ЗАПИСКА

О событии от {ДАТА_СОБЫТИЯ} сообщаю следующее:
{ТЕКСТ}

Дата: {ДАТА_ДОКУМЕНТА}
Подпись: __________________ / {ФИО_КОРОТКОЕ} /');
INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base,body_text) SELECT 'hr-vacation','Заявление на отпуск','vacation',1,'["ФИО","ДОЛЖНОСТЬ","ОТДЕЛ","ДАТА_С","ДАТА_ПО","ДНЕЙ"]','[]',X'',X'','Владельцу компании
{РУКОВОДИТЕЛЬ_КОРОТКО}
от {ФИО}
{ДОЛЖНОСТЬ}, подразделение «{ОТДЕЛ}»

ЗАЯВЛЕНИЕ НА ОТПУСК

Прошу предоставить ежегодный оплачиваемый отпуск с {ДАТА_С} по {ДАТА_ПО}, продолжительностью {ДНЕЙ} календарных дней.

Дата: {ДАТА_ДОКУМЕНТА}
Подпись: __________________ / {ФИО_КОРОТКОЕ} /' WHERE NOT EXISTS(SELECT 1 FROM document_templates WHERE kind='vacation');
INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base,body_text) SELECT 'hr-transfer','Заявление о переносе отпуска','transfer',1,'["ФИО","ДОЛЖНОСТЬ","ОТДЕЛ","СТАРАЯ_ДАТА_С","СТАРАЯ_ДАТА_ПО","НОВАЯ_ДАТА_С","НОВАЯ_ДАТА_ПО","ДНЕЙ","ОСНОВАНИЕ"]','[]',X'',X'','Владельцу компании
{РУКОВОДИТЕЛЬ_КОРОТКО}
от {ФИО}
{ДОЛЖНОСТЬ}, подразделение «{ОТДЕЛ}»

ЗАЯВЛЕНИЕ О ПЕРЕНОСЕ ОТПУСКА

Прошу перенести отпуск, запланированный с {СТАРАЯ_ДАТА_С} по {СТАРАЯ_ДАТА_ПО}, на период с {НОВАЯ_ДАТА_С} по {НОВАЯ_ДАТА_ПО}, продолжительностью {ДНЕЙ} календарных дней.
Основание: {ОСНОВАНИЕ}

Дата: {ДАТА_ДОКУМЕНТА}
Подпись: __________________ / {ФИО_КОРОТКОЕ} /' WHERE NOT EXISTS(SELECT 1 FROM document_templates WHERE kind='transfer');
INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base,body_text) SELECT 'hr-dayoff','Заявление на отгул','dayoff',1,'["ФИО","ДОЛЖНОСТЬ","ОТДЕЛ","ДАТА_С","ДАТА_ПО","ДНЕЙ"]','[]',X'',X'','Владельцу компании
{РУКОВОДИТЕЛЬ_КОРОТКО}
от {ФИО}
{ДОЛЖНОСТЬ}, подразделение «{ОТДЕЛ}»

ЗАЯВЛЕНИЕ НА ОТГУЛ

Прошу предоставить отгул с {ДАТА_С} по {ДАТА_ПО}, продолжительностью {ДНЕЙ} календарных дней.

Дата: {ДАТА_ДОКУМЕНТА}
Подпись: __________________ / {ФИО_КОРОТКОЕ} /' WHERE NOT EXISTS(SELECT 1 FROM document_templates WHERE kind='dayoff');
INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base,body_text) SELECT 'hr-dismissal','Заявление на увольнение','dismissal',1,'["ФИО","ДОЛЖНОСТЬ","ОТДЕЛ","ДАТА_УВОЛЬНЕНИЯ"]','[]',X'',X'','Владельцу компании
{РУКОВОДИТЕЛЬ_КОРОТКО}
от {ФИО}
{ДОЛЖНОСТЬ}, подразделение «{ОТДЕЛ}»

ЗАЯВЛЕНИЕ НА УВОЛЬНЕНИЕ

Прошу уволить меня по собственному желанию {ДАТА_УВОЛЬНЕНИЯ}.

Дата: {ДАТА_ДОКУМЕНТА}
Подпись: __________________ / {ФИО_КОРОТКОЕ} /' WHERE NOT EXISTS(SELECT 1 FROM document_templates WHERE kind='dismissal');
INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base,body_text) SELECT 'hr-advance','Заявление на аванс','advance',1,'["ФИО","ДОЛЖНОСТЬ","ОТДЕЛ","МЕСЯЦ_АВАНСА","СУММА","ПРИЧИНА"]','[]',X'',X'','Владельцу компании
{РУКОВОДИТЕЛЬ_КОРОТКО}
от {ФИО}
{ДОЛЖНОСТЬ}, подразделение «{ОТДЕЛ}»

ЗАЯВЛЕНИЕ НА АВАНС

Прошу выплатить аванс за {МЕСЯЦ_АВАНСА} в размере {СУММА} рублей.
Причина: {ПРИЧИНА}

Дата: {ДАТА_ДОКУМЕНТА}
Подпись: __________________ / {ФИО_КОРОТКОЕ} /' WHERE NOT EXISTS(SELECT 1 FROM document_templates WHERE kind='advance');
INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base,body_text) SELECT 'hr-position-transfer','Заявление о переводе','position_transfer',1,'["ФИО","ДОЛЖНОСТЬ","ОТДЕЛ","НОВАЯ_ДОЛЖНОСТЬ","ДАТА_ПЕРЕВОДА"]','[]',X'',X'','Владельцу компании
{РУКОВОДИТЕЛЬ_КОРОТКО}
от {ФИО}
{ДОЛЖНОСТЬ}, подразделение «{ОТДЕЛ}»

ЗАЯВЛЕНИЕ О ПЕРЕВОДЕ

Прошу перевести меня на должность {НОВАЯ_ДОЛЖНОСТЬ} с {ДАТА_ПЕРЕВОДА}.

Дата: {ДАТА_ДОКУМЕНТА}
Подпись: __________________ / {ФИО_КОРОТКОЕ} /' WHERE NOT EXISTS(SELECT 1 FROM document_templates WHERE kind='position_transfer');
ALTER TABLE vacations ADD COLUMN planned_starts TEXT;
ALTER TABLE vacations ADD COLUMN planned_ends TEXT;
ALTER TABLE vacations ADD COLUMN created_by TEXT REFERENCES employees(id);
UPDATE vacations SET planned_starts=starts,planned_ends=ends WHERE planned_starts IS NULL OR planned_ends IS NULL;
CREATE TABLE vacation_entitlements (
 employee_id TEXT NOT NULL REFERENCES employees(id),year INTEGER NOT NULL CHECK(year BETWEEN 2000 AND 2100),
 days INTEGER NOT NULL CHECK(days BETWEEN 0 AND 366),updated_at INTEGER NOT NULL,updated_by TEXT REFERENCES employees(id),
 PRIMARY KEY(employee_id,year)
);
CREATE TABLE vacation_history (
 id TEXT PRIMARY KEY,vacation_id TEXT NOT NULL REFERENCES vacations(id) ON DELETE CASCADE,
 employee_id TEXT NOT NULL REFERENCES employees(id),actor_id TEXT REFERENCES employees(id),action TEXT NOT NULL,
 starts TEXT NOT NULL,ends TEXT NOT NULL,planned_starts TEXT,planned_ends TEXT,status TEXT NOT NULL,created_at INTEGER NOT NULL
);
CREATE INDEX vacation_history_row ON vacation_history(vacation_id,created_at);
CREATE TRIGGER vacation_history_insert AFTER INSERT ON vacations BEGIN
 INSERT INTO vacation_history VALUES(lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),NEW.id,NEW.employee_id,NEW.created_by,NEW.status,NEW.starts,NEW.ends,NEW.planned_starts,NEW.planned_ends,NEW.status,NEW.created_at);
END;
CREATE TRIGGER vacation_history_update AFTER UPDATE OF starts,ends,status,planned_starts,planned_ends ON vacations
 WHEN OLD.starts<>NEW.starts OR OLD.ends<>NEW.ends OR OLD.status<>NEW.status OR OLD.planned_starts<>NEW.planned_starts OR OLD.planned_ends<>NEW.planned_ends BEGIN
 INSERT INTO vacation_history VALUES(lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),NEW.id,NEW.employee_id,NEW.decision_by,'change',NEW.starts,NEW.ends,NEW.planned_starts,NEW.planned_ends,NEW.status,coalesce(NEW.decision_at,CAST(unixepoch('now')*1000 AS INTEGER)));
END;
CREATE TABLE vacation_reminders (
 vacation_id TEXT NOT NULL REFERENCES vacations(id) ON DELETE CASCADE,employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind='14d'),created_at INTEGER NOT NULL,PRIMARY KEY(vacation_id,employee_id,kind)
);
CREATE TABLE hr_document_cases (
 id TEXT PRIMARY KEY,template_id TEXT REFERENCES document_templates(id),employee_id TEXT NOT NULL REFERENCES employees(id),
 vacation_id TEXT REFERENCES vacations(id),year INTEGER,title TEXT NOT NULL,kind TEXT NOT NULL,fields_json TEXT NOT NULL CHECK(json_valid(fields_json)),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN('draft','review','checked','approved','signed','rejected','archived')),
 created_by TEXT NOT NULL REFERENCES employees(id),current_holder TEXT REFERENCES employees(id),
 checked_by TEXT REFERENCES employees(id),checked_at INTEGER,version INTEGER NOT NULL DEFAULT 1,
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,archived_at INTEGER
);
CREATE INDEX hr_document_employee ON hr_document_cases(employee_id,updated_at DESC);
CREATE INDEX hr_document_holder ON hr_document_cases(current_holder,status,updated_at DESC);
CREATE INDEX hr_document_vacation ON hr_document_cases(vacation_id);
CREATE TABLE hr_document_versions (
 id TEXT PRIMARY KEY,case_id TEXT NOT NULL REFERENCES hr_document_cases(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL,object_id TEXT NOT NULL REFERENCES storage_objects(id),source_object_id TEXT REFERENCES storage_objects(id),
 filename TEXT NOT NULL,mime TEXT NOT NULL,uploaded_by TEXT NOT NULL REFERENCES employees(id),created_at INTEGER NOT NULL,
 UNIQUE(case_id,ordinal)
);
CREATE TABLE hr_document_comments (
 id TEXT PRIMARY KEY,case_id TEXT NOT NULL REFERENCES hr_document_cases(id) ON DELETE CASCADE,
 actor_id TEXT NOT NULL REFERENCES employees(id),body TEXT NOT NULL,created_at INTEGER NOT NULL
);
CREATE INDEX hr_document_comments_date ON hr_document_comments(case_id,created_at);
CREATE TABLE hr_document_events (
 id TEXT PRIMARY KEY,case_id TEXT NOT NULL REFERENCES hr_document_cases(id) ON DELETE CASCADE,
 actor_id TEXT REFERENCES employees(id),recipient_id TEXT REFERENCES employees(id),action TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL
);
CREATE INDEX hr_document_events_date ON hr_document_events(case_id,created_at);
CREATE INDEX hr_document_events_recipient ON hr_document_events(recipient_id,created_at DESC);
ALTER TABLE push_queue ADD COLUMN target_path TEXT;
DROP TRIGGER push_vacation_new;
CREATE TRIGGER push_vacation_new AFTER INSERT ON vacations WHEN NEW.status='requested' BEGIN
 INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created,target_path) SELECT 'vac:'||NEW.id||':'||a.employee_id,a.employee_id,'notification',NEW.created_at,'/#vacation-register?year='||substr(NEW.starts,1,4)||'&vacation='||NEW.id FROM accounts a JOIN employees e ON e.id=a.employee_id WHERE a.role_key IN('owner','administrator') AND a.active=1 AND e.active=1 AND a.employee_id<>NEW.employee_id; END;
DROP TRIGGER push_vacation_decide;
CREATE TRIGGER push_vacation_decide AFTER UPDATE OF status ON vacations WHEN NEW.status IN ('approved','declined') AND NEW.status<>OLD.status BEGIN
 INSERT OR IGNORE INTO push_queue(id,employee_id,kind,created,target_path) VALUES('vac:'||NEW.id||':'||NEW.status,NEW.employee_id,'notification',CAST(unixepoch('now')*1000 AS INTEGER),'/#vacation-register?year='||substr(NEW.starts,1,4)||'&vacation='||NEW.id); END;
UPDATE app_meta SET value='43' WHERE key='schema_version';
