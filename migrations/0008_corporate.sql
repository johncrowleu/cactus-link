CREATE TABLE company_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  creator_id TEXT NOT NULL REFERENCES employees(id),
  assignee_id TEXT NOT NULL REFERENCES employees(id),
  status TEXT NOT NULL CHECK(status IN ('Новая','В работе','На проверке','Готово','Отменена')),
  priority TEXT NOT NULL CHECK(priority IN ('Низкий','Обычный','Высокий','Срочно')),
  due TEXT,
  result TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX company_tasks_creator ON company_tasks(creator_id,updated);
CREATE INDEX company_tasks_assignee ON company_tasks(assignee_id,updated);
CREATE TABLE company_task_comments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES company_tasks(id),
  author_id TEXT NOT NULL REFERENCES employees(id),
  message TEXT NOT NULL,
  created TEXT NOT NULL
);
CREATE INDEX company_task_comment_order ON company_task_comments(task_id,created,id);
CREATE TABLE company_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  starts TEXT NOT NULL,
  ends TEXT NOT NULL,
  theme TEXT NOT NULL CHECK(theme IN ('mint','forest','gold','sky','rose')),
  font TEXT NOT NULL CHECK(font IN ('system','serif','round')),
  author_id TEXT NOT NULL REFERENCES employees(id),
  updated TEXT NOT NULL,
  active INTEGER NOT NULL CHECK(active IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1,
  CHECK(starts<=ends)
);
CREATE INDEX company_events_active_date ON company_events(active,starts);
UPDATE app_meta SET value='8' WHERE key='schema_version';
