-- Optional planning features; old tasks keep their existing workflow.
ALTER TABLE company_tasks ADD COLUMN require_approval INTEGER NOT NULL DEFAULT 0 CHECK(require_approval IN (0,1));
ALTER TABLE company_tasks ADD COLUMN last_actor_id TEXT REFERENCES employees(id);
CREATE TABLE task_relations (
 task_id TEXT NOT NULL REFERENCES company_tasks(id),
 required_id TEXT NOT NULL REFERENCES company_tasks(id),
 kind TEXT NOT NULL CHECK(kind IN ('subtask','dependency')),
 PRIMARY KEY(task_id,required_id), CHECK(task_id<>required_id)
);
CREATE UNIQUE INDEX task_one_parent ON task_relations(required_id) WHERE kind='subtask';
CREATE INDEX task_relation_reverse ON task_relations(required_id,task_id);
CREATE TRIGGER task_relation_no_cycle BEFORE INSERT ON task_relations BEGIN
 SELECT RAISE(ABORT,'task_relation_limit') WHERE (SELECT count(*) FROM task_relations WHERE task_id=NEW.task_id)>=100;
 SELECT RAISE(ABORT,'task_relation_cycle') WHERE EXISTS(
  WITH RECURSIVE reachable(id) AS (SELECT NEW.required_id UNION SELECT r.required_id FROM task_relations r JOIN reachable p ON r.task_id=p.id)
  SELECT 1 FROM reachable WHERE id=NEW.task_id);
 SELECT RAISE(ABORT,'task_relation_closed') WHERE EXISTS(SELECT 1 FROM company_tasks WHERE id=NEW.task_id AND (deleted_at IS NOT NULL OR status IN ('Готово','Отменена'))) OR EXISTS(SELECT 1 FROM company_tasks WHERE id=NEW.required_id AND deleted_at IS NOT NULL);
END;
CREATE TRIGGER task_finish_requirements BEFORE UPDATE OF status ON company_tasks WHEN NEW.status='Готово' AND OLD.status<>NEW.status BEGIN
 SELECT RAISE(ABORT,'task_unfinished_requirements') WHERE EXISTS(SELECT 1 FROM task_relations r JOIN company_tasks t ON t.id=r.required_id WHERE r.task_id=NEW.id AND (t.deleted_at IS NOT NULL OR t.status<>'Готово'));
 SELECT RAISE(ABORT,'task_approval_required') WHERE NEW.require_approval=1 AND OLD.status<>'На проверке';
END;
CREATE TRIGGER task_active_requirements BEFORE UPDATE OF deleted_at,status ON company_tasks WHEN (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL) OR (OLD.status='Готово' AND NEW.status<>'Готово') BEGIN
 SELECT RAISE(ABORT,'task_required_by_other') WHERE EXISTS(SELECT 1 FROM task_relations r JOIN company_tasks t ON t.id=r.task_id WHERE r.required_id=NEW.id AND t.deleted_at IS NULL AND (t.status='Готово' OR (NEW.deleted_at IS NOT NULL AND t.status<>'Отменена')));
END;
CREATE TRIGGER task_unlink_deleted AFTER UPDATE OF deleted_at ON company_tasks WHEN NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL BEGIN
 DELETE FROM task_relations WHERE task_id=NEW.id OR required_id=NEW.id;
END;
CREATE INDEX task_open_due ON company_tasks(due,assignee_id,id) WHERE deleted_at IS NULL AND status NOT IN ('Готово','Отменена') AND due IS NOT NULL;
CREATE INDEX task_flow_status ON company_tasks(flow_id,status) WHERE deleted_at IS NULL;
CREATE TABLE task_history (
 task_id TEXT NOT NULL REFERENCES company_tasks(id), version INTEGER NOT NULL,
 actor_id TEXT REFERENCES employees(id), at TEXT NOT NULL, kind TEXT NOT NULL,
 changes TEXT NOT NULL CHECK(json_valid(changes)), PRIMARY KEY(task_id,version)
);
INSERT INTO task_history SELECT id,version,NULL,updated,'baseline',json_object('status',status,'assignee',assignee_id,'due',due) FROM company_tasks;
CREATE TRIGGER task_history_create AFTER INSERT ON company_tasks BEGIN
 INSERT INTO task_history VALUES(NEW.id,NEW.version,NEW.creator_id,NEW.created,'created',json_object('status',NEW.status,'assignee',NEW.assignee_id,'due',NEW.due));
END;
CREATE TRIGGER task_history_update AFTER UPDATE OF version ON company_tasks WHEN NEW.version>OLD.version BEGIN
 INSERT INTO task_history VALUES(NEW.id,NEW.version,NEW.last_actor_id,NEW.updated,CASE WHEN NEW.deleted_at IS NOT NULL THEN 'deleted' ELSE 'updated' END,
 json_object('statusBefore',OLD.status,'status',NEW.status,'titleChanged',NEW.title<>OLD.title,'descriptionChanged',NEW.description<>OLD.description,'resultChanged',NEW.result<>OLD.result,'assigneeBefore',OLD.assignee_id,'assignee',NEW.assignee_id,'dueBefore',OLD.due,'due',NEW.due,'priorityBefore',OLD.priority,'priority',NEW.priority,'projectChanged',NEW.project_id IS NOT OLD.project_id,'flowChanged',NEW.flow_id IS NOT OLD.flow_id,'approvalBefore',OLD.require_approval,'approval',NEW.require_approval));
END;
CREATE TABLE task_recurrences (
 id TEXT PRIMARY KEY, template_id TEXT NOT NULL REFERENCES task_templates(id), creator_id TEXT NOT NULL REFERENCES employees(id),
 interval_days INTEGER NOT NULL CHECK(interval_days IN (1,7,14,28)), next_date TEXT NOT NULL,
 due_days INTEGER NOT NULL CHECK(due_days BETWEEN 0 AND 90), active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 version INTEGER NOT NULL DEFAULT 1, error TEXT, last_date TEXT
);
CREATE INDEX task_recurrence_due ON task_recurrences(active,next_date);
CREATE TABLE task_deadline_notices(task_id TEXT NOT NULL REFERENCES company_tasks(id),due TEXT NOT NULL,employee_id TEXT NOT NULL REFERENCES employees(id),PRIMARY KEY(task_id,due,employee_id));
UPDATE app_meta SET value='35' WHERE key='schema_version';
