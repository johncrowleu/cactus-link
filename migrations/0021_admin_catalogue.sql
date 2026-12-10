-- Named role presets are administrator-managed templates, not new privilege levels.
CREATE TABLE role_presets (
 id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
 base_role TEXT NOT NULL CHECK(base_role IN ('employee','manager','deputy','picker','controller','driver','operator')),
 permissions_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(permissions_json)),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),
 updated_at INTEGER NOT NULL
);
INSERT INTO role_presets(id,name,base_role,permissions_json,updated_at) VALUES
 ('role_employee','Сотрудник','employee','[]',0),('role_manager','Руководитель','manager','[]',0),
 ('role_deputy','Старший кладовщик','deputy','[]',0),('role_picker','Сборщик','picker','[]',0),
 ('role_controller','Контролёр','controller','[]',0),('role_driver','Водитель','driver','[]',0),('role_operator','Оператор','operator','[]',0);
ALTER TABLE accounts ADD COLUMN role_preset_id TEXT REFERENCES role_presets(id);
CREATE TABLE position_catalog (
 id TEXT PRIMARY KEY, title TEXT NOT NULL UNIQUE COLLATE NOCASE, genitive TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), updated_at INTEGER NOT NULL
);
CREATE TABLE admin_documents (
 id TEXT PRIMARY KEY, employee_id TEXT REFERENCES employees(id),
 title TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL,
 content BLOB NOT NULL CHECK(length(content) BETWEEN 1 AND 1048576),
 uploaded_by TEXT NOT NULL REFERENCES employees(id), created_at INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN('new','seen','processed'))
);
CREATE INDEX admin_documents_date ON admin_documents(created_at DESC);
UPDATE app_meta SET value='21' WHERE key='schema_version';
