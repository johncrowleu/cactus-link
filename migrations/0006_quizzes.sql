CREATE TABLE quizzes (
  id TEXT PRIMARY KEY, warehouse TEXT NOT NULL, owner TEXT NOT NULL REFERENCES employees(id),
  payload TEXT NOT NULL CHECK(json_valid(payload)), created TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE quiz_jobs (
  id TEXT PRIMARY KEY, quiz_id TEXT NOT NULL REFERENCES quizzes(id), employee TEXT NOT NULL REFERENCES employees(id),
  test TEXT NOT NULL CHECK(json_valid(test)), answers TEXT NOT NULL CHECK(json_valid(answers)),
  status TEXT NOT NULL CHECK(status IN ('Назначен','В процессе','Завершён')),
  score INTEGER, max_score INTEGER, version INTEGER NOT NULL DEFAULT 1,
  assigned TEXT NOT NULL, started TEXT, completed TEXT,
  UNIQUE(quiz_id, employee)
);
--> statement-breakpoint
CREATE INDEX quiz_jobs_employee ON quiz_jobs(employee,assigned);
