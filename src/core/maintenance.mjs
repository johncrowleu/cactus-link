const SLOT=15*60*1000;
// Fixed batches prevent an unusually old workspace from exceeding D1 statement limits.
// Expired sessions are already invalid even if the job has not yet run.
export async function pruneExpiredAuth(db,now=Date.now()){
 const [sessions,,limits]=await db.batch([
  db.prepare('DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at<=? ORDER BY expires_at LIMIT 500)').bind(now),
  db.prepare('DELETE FROM task_notification_history WHERE id IN (SELECT id FROM task_notification_history WHERE created<? ORDER BY created LIMIT 500)').bind(now-90*86400000),
  db.prepare('DELETE FROM login_limits WHERE rowid IN (SELECT rowid FROM login_limits WHERE window<? ORDER BY window LIMIT 500)').bind(Math.floor(now/SLOT)-2),
 ]);
 return {sessions:sessions.meta?.changes??0,limits:limits.meta?.changes??0};
}
