ALTER TABLE employees ADD COLUMN warehouse TEXT NOT NULL DEFAULT '';
ALTER TABLE employees ADD COLUMN department TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN username TEXT COLLATE NOCASE;
CREATE UNIQUE INDEX accounts_username ON accounts(username) WHERE username IS NOT NULL;
CREATE UNIQUE INDEX accounts_employee ON accounts(employee_id);
CREATE INDEX employees_warehouse ON employees(warehouse, active);
CREATE TABLE login_limits (
  key TEXT NOT NULL,
  window INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY(key,window)
);
CREATE INDEX login_limits_window ON login_limits(window);
CREATE VIEW users AS
SELECT e.id,e.display_name AS name,e.warehouse,e.department,a.email,
       CASE WHEN a.role_key='owner' THEN 'admin'
         WHEN EXISTS (SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='revision.manage' AND p.allowed=1) THEN 'manager'
         ELSE 'employee' END AS role,
       CASE WHEN a.role_key='owner' OR EXISTS (SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='chat.use' AND p.allowed=1) THEN 1 ELSE 0 END AS can_chat,
       CASE WHEN a.active=1 AND e.active=1 THEN 1 ELSE 0 END AS active
FROM employees e JOIN accounts a ON a.employee_id=e.id;
