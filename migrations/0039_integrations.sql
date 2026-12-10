CREATE TABLE integration_connections (
 id TEXT PRIMARY KEY, provider TEXT NOT NULL CHECK(provider IN ('telegram','sheets','bitrix','onec','rest')),
 name TEXT NOT NULL, config_json TEXT NOT NULL, secret_box TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)), status TEXT NOT NULL DEFAULT 'ready',
 info_json TEXT NOT NULL DEFAULT '{}', revision INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL, created_by TEXT NOT NULL
);
CREATE TABLE integration_operations (
 id TEXT PRIMARY KEY, connection_id TEXT NOT NULL REFERENCES integration_connections(id) ON DELETE CASCADE,
 action TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','success','failed','uncertain')),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 request_hash TEXT NOT NULL, result_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX integration_operations_recent ON integration_operations(connection_id,created_at DESC);
CREATE TABLE integration_rules (
 id TEXT PRIMARY KEY, connection_id TEXT NOT NULL REFERENCES integration_connections(id) ON DELETE CASCADE,
 title TEXT NOT NULL, event_type TEXT NOT NULL CHECK(event_type IN ('manual','task.created','revision.closed','revision.shortage')),
 chat_id TEXT NOT NULL, message TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)), created_at INTEGER NOT NULL
);
CREATE TABLE integration_jobs (
 id TEXT PRIMARY KEY, rule_id TEXT NOT NULL REFERENCES integration_rules(id) ON DELETE CASCADE,
 event_id TEXT NOT NULL, connection_revision INTEGER NOT NULL, created_at INTEGER NOT NULL,
 state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','done','skipped','failed','uncertain')),
 UNIQUE(rule_id,event_id)
);
CREATE INDEX integration_jobs_queue ON integration_jobs(state,created_at);
CREATE TABLE integration_api_keys (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
 scope TEXT NOT NULL CHECK(scope IN ('inventory.read')), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1))
);
CREATE TRIGGER integration_task_created AFTER INSERT ON company_tasks BEGIN
 INSERT OR IGNORE INTO integration_jobs(id,rule_id,event_id,connection_revision,created_at)
 SELECT lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),r.id,NEW.id,c.revision,unixepoch()*1000
 FROM integration_rules r JOIN integration_connections c ON c.id=r.connection_id
 WHERE r.event_type='task.created' AND r.enabled=1 AND c.enabled=1 AND c.status='ready';
END;
CREATE TRIGGER integration_revision_closed AFTER UPDATE OF state ON revisions WHEN NEW.state='closed' AND OLD.state<>'closed' BEGIN
 INSERT OR IGNORE INTO integration_jobs(id,rule_id,event_id,connection_revision,created_at)
 SELECT lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6))),r.id,NEW.id,c.revision,unixepoch()*1000
 FROM integration_rules r JOIN integration_connections c ON c.id=r.connection_id
 WHERE r.enabled=1 AND c.enabled=1 AND c.status='ready' AND (r.event_type='revision.closed' OR (r.event_type='revision.shortage' AND NEW.ruleset>=3 AND EXISTS(SELECT 1 FROM sections s JOIN revision_final_metrics m ON m.section_id=s.id WHERE s.revision_id=NEW.id AND m.minus_units>0)));
END;
UPDATE app_meta SET value='39' WHERE key='schema_version';
