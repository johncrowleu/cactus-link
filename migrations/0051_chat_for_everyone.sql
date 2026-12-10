DROP VIEW users;
CREATE VIEW users AS
SELECT e.id,e.display_name AS name,e.warehouse,e.department,a.email,
       CASE WHEN a.role_key IN ('owner','administrator') THEN 'admin'
         WHEN EXISTS (SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='revision.manage' AND p.allowed=1) THEN 'manager'
         ELSE 'employee' END AS role,
       1 AS can_chat,
       CASE WHEN a.role_key IN ('owner','administrator','deputy') OR EXISTS (SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND (p.permission_key IN ('tasks.read','tasks.write') OR p.permission_key LIKE 'acl:action:task.%') AND p.allowed=1) THEN CASE WHEN a.role_key IN ('owner','administrator') OR NOT EXISTS(SELECT 1 FROM permission_overrides p WHERE p.account_id=a.id AND p.permission_key='acl:scope:tasks.scope:none' AND p.allowed=1) THEN 1 ELSE 0 END ELSE 0 END AS can_tasks,
       CASE WHEN a.active=1 AND e.active=1 THEN 1 ELSE 0 END AS active
FROM employees e JOIN accounts a ON a.employee_id=e.id;
UPDATE app_meta SET value='49' WHERE key='schema_version';
