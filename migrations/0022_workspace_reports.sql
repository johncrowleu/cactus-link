-- Additive: preserves existing identities, salary history, documents and revision records.
CREATE TABLE payroll_motivations (
 employee_id TEXT PRIMARY KEY REFERENCES employees(id), config TEXT NOT NULL CHECK(json_valid(config)),
 updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL REFERENCES employees(id)
);
CREATE TABLE payroll_calculations (
 employee_id TEXT NOT NULL REFERENCES employees(id), month TEXT NOT NULL,
 calculation TEXT NOT NULL CHECK(json_valid(calculation)), updated_at INTEGER NOT NULL,
 updated_by TEXT NOT NULL REFERENCES employees(id), PRIMARY KEY(employee_id,month)
);
CREATE TABLE inventory_books (
 warehouse TEXT PRIMARY KEY, version TEXT NOT NULL UNIQUE, count INTEGER NOT NULL,
 updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL REFERENCES employees(id)
);
CREATE TABLE inventory_book_chunks (
 warehouse TEXT NOT NULL REFERENCES inventory_books(warehouse) ON DELETE CASCADE,
 version TEXT NOT NULL, ordinal INTEGER NOT NULL, rows_json TEXT NOT NULL CHECK(json_valid(rows_json)),
 PRIMARY KEY(warehouse,version,ordinal)
);
ALTER TABLE admin_documents ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN('private','public','restricted'));
CREATE TABLE document_department_access (
 document_id TEXT NOT NULL REFERENCES admin_documents(id) ON DELETE CASCADE,
 department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE, PRIMARY KEY(document_id,department_id)
);
CREATE TABLE document_employee_access (
 document_id TEXT NOT NULL REFERENCES admin_documents(id) ON DELETE CASCADE,
 employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE, PRIMARY KEY(document_id,employee_id)
);
UPDATE app_meta SET value='22' WHERE key='schema_version';
