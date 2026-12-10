-- Company courses: immutable published courses and independent learning attempts.
CREATE TABLE academy_courses (
 id TEXT PRIMARY KEY, warehouse TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES employees(id),
 draft TEXT NOT NULL CHECK(json_valid(draft)), revision INTEGER NOT NULL DEFAULT 1,
 published INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)), updated INTEGER NOT NULL
);
CREATE TABLE academy_versions (
 course_id TEXT NOT NULL REFERENCES academy_courses(id), version INTEGER NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)), published_at INTEGER NOT NULL,
 PRIMARY KEY(course_id,version)
);
CREATE TABLE academy_rules (
 id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES academy_courses(id), version INTEGER NOT NULL,
 scope TEXT NOT NULL CHECK(scope IN('all','department','position','employee')), target TEXT NOT NULL,
 required INTEGER NOT NULL CHECK(required IN(0,1)), due_date TEXT NOT NULL DEFAULT '', due_days INTEGER NOT NULL DEFAULT 0,
 repeat_days INTEGER NOT NULL DEFAULT 0, automatic INTEGER NOT NULL CHECK(automatic IN(0,1)), created INTEGER NOT NULL,
 FOREIGN KEY(course_id,version) REFERENCES academy_versions(course_id,version)
);
CREATE TABLE academy_enrollments (
 id TEXT PRIMARY KEY, course_id TEXT NOT NULL, version INTEGER NOT NULL, employee_id TEXT NOT NULL REFERENCES employees(id),
 cycle INTEGER NOT NULL DEFAULT 1, rule_id TEXT REFERENCES academy_rules(id), required INTEGER NOT NULL CHECK(required IN(0,1)),
 assigned INTEGER NOT NULL, due TEXT NOT NULL DEFAULT '', completed INTEGER, state TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(state)), revision INTEGER NOT NULL DEFAULT 1,
 FOREIGN KEY(course_id,version) REFERENCES academy_versions(course_id,version), UNIQUE(course_id,version,employee_id,cycle)
);
CREATE INDEX academy_enrollments_employee ON academy_enrollments(employee_id,assigned DESC);
CREATE INDEX academy_enrollments_course ON academy_enrollments(course_id,version,employee_id,cycle DESC);
CREATE INDEX academy_rules_course ON academy_rules(course_id,version);
CREATE TABLE academy_assets (id TEXT PRIMARY KEY REFERENCES storage_objects(id) ON DELETE CASCADE, owner_id TEXT NOT NULL REFERENCES employees(id));
