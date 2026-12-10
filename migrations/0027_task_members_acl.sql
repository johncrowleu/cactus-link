CREATE TABLE task_project_members(project_id TEXT NOT NULL REFERENCES task_projects(id),employee_id TEXT NOT NULL REFERENCES employees(id),PRIMARY KEY(project_id,employee_id));
CREATE TABLE task_members(task_id TEXT NOT NULL REFERENCES company_tasks(id),employee_id TEXT NOT NULL REFERENCES employees(id),kind TEXT NOT NULL CHECK(kind IN ('coexecutor','observer')),PRIMARY KEY(task_id,employee_id));
CREATE INDEX task_member_employee ON task_members(employee_id,task_id);
CREATE INDEX project_member_employee ON task_project_members(employee_id,project_id);
ALTER TABLE company_tasks ADD COLUMN deleted_at TEXT;
ALTER TABLE role_presets ADD COLUMN policy_json TEXT CHECK(policy_json IS NULL OR json_valid(policy_json));
DROP VIEW users;
CREATE VIEW users AS
SELECT e.id,e.display_name AS name,e.warehouse,e.department,a.email,
       CASE WHEN a.role_key IN ('owner','administrator') THEN 'admin'
         WHEN EXISTS (SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='revision.manage' AND p.allowed=1) THEN 'manager'
         ELSE 'employee' END AS role,
       CASE WHEN a.role_key IN ('owner','administrator') OR EXISTS (SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='chat.use' AND p.allowed=1) THEN 1 ELSE 0 END AS can_chat,
       CASE WHEN a.role_key IN ('owner','administrator','deputy') OR EXISTS (SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND (p.permission_key IN ('tasks.read','tasks.write') OR p.permission_key LIKE 'acl:action:task.%') AND p.allowed=1) THEN CASE WHEN a.role_key IN ('owner','administrator') OR NOT EXISTS(SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='acl:scope:tasks.scope:none' AND p.allowed=1) THEN 1 ELSE 0 END ELSE 0 END AS can_tasks,
       CASE WHEN a.active=1 AND e.active=1 THEN 1 ELSE 0 END AS active
FROM employees e JOIN accounts a ON a.employee_id=e.id;
UPDATE app_meta SET value='27' WHERE key='schema_version';
