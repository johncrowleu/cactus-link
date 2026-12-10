-- Role ceilings are enforced at authentication, without destroying stored overrides.
DROP VIEW users;
CREATE VIEW users AS SELECT e.id,e.display_name AS name,e.warehouse,e.department,a.email,
 CASE WHEN a.role_key IN ('owner','administrator') THEN 'admin'
 WHEN a.role_key='manager' AND EXISTS(SELECT 1 FROM departments d WHERE d.active=1 AND d.leader_id=e.id) THEN 'manager' ELSE 'employee' END AS role,
 1 AS can_chat,1 AS can_tasks,CASE WHEN a.active=1 AND e.active=1 THEN 1 ELSE 0 END AS active
 FROM employees e JOIN accounts a ON a.employee_id=e.id;
UPDATE role_presets SET policy_json=json_set(policy_json,'$.scopes."salary.read"','self','$.scopes."time.read"','self','$.scopes."time.write"','none','$.scopes."summary.read"','self','$.scopes."payroll.manage"','none','$.scopes."payments.read"','none','$.scopes."payments.write"','none','$.scopes."accountable.read"','none','$.scopes."accountable.write"','none','$.scopes."directory.read"','none','$.switches."reports.read"',json('false')) WHERE id='role_deputy';
INSERT OR IGNORE INTO role_presets(id,name,base_role,permissions_json,active,updated_at,policy_json)
 SELECT 'role_logistics_director','Директор по логистике','manager',permissions_json,1,CAST(unixepoch('now')*1000 AS INTEGER),policy_json FROM role_presets WHERE id='role_manager';
