CREATE INDEX department_children ON departments(parent_id,active);
CREATE INDEX department_leader ON departments(leader_id,active);
CREATE INDEX sections_first_worker ON sections(worker_1,revision_id);
CREATE INDEX sections_second_worker ON sections(worker_2,revision_id);
CREATE INDEX revision_event_action ON revision_events(revision_id,action,at);
--> statement-breakpoint
CREATE TRIGGER department_cycle_update BEFORE UPDATE OF parent_id ON departments
WHEN new.parent_id IS NOT NULL AND EXISTS (
  WITH RECURSIVE ancestors(id) AS (
    SELECT new.parent_id
    UNION
    SELECT d.parent_id FROM departments d JOIN ancestors a ON a.id=d.id WHERE d.parent_id IS NOT NULL
  ) SELECT 1 FROM ancestors WHERE id=new.id
)
BEGIN
  SELECT RAISE(ABORT,'department hierarchy cycle');
END;
--> statement-breakpoint
UPDATE app_meta SET value='16' WHERE key='schema_version';
