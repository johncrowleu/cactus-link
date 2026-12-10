CREATE TABLE ai_personal_profiles (
 employee_id TEXT PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
 profile TEXT NOT NULL CHECK(json_valid(profile)),
 revision INTEGER NOT NULL DEFAULT 0
);
