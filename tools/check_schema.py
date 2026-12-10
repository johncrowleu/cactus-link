from pathlib import Path
import sqlite3
root=Path(__file__).resolve().parent.parent
c=sqlite3.connect(':memory:');c.execute('PRAGMA foreign_keys=ON')
for p in sorted((root/'migrations').glob('*.sql')): c.executescript(p.read_text())
assert c.execute("select value from app_meta where key='schema_version'").fetchone()==('58',)
assert c.execute('pragma integrity_check').fetchone()==('ok',)
try:
    c.execute("insert into accounts(id,employee_id,email,role_key) values('a','not_exist','x@example.invalid','test')")
except sqlite3.IntegrityError: pass
else: raise AssertionError('Missing FK')
print('SQLite schema: OK')

# Cloudflare-compatible compound SELECT regression: stock SQLite otherwise allows 500 terms.
feed=(root/'src/profile-inbox.mjs').read_text().split('const feed=`',1)[1].split('`;',1)[0]
c.setlimit(sqlite3.SQLITE_LIMIT_COMPOUND_SELECT,5)
c.setlimit(sqlite3.SQLITE_LIMIT_VARIABLE_NUMBER,100)
c.setlimit(sqlite3.SQLITE_LIMIT_SQL_LENGTH,100000)
flags=['employee','employee','employee','[]','employee','[]',1,'employee',1,'2026-11-27','2026-11-27',1,'employee',1,'employee',0,'employee',0,'employee','employee',0,'employee',1,1,0,1,1,0,'employee',1,'employee',1,'employee','employee']
for suffix,params in [
    ('SELECT count(*) FROM personal_feed WHERE archived=0 AND read_at IS NULL',[]),
    ('SELECT category,count(*) FROM personal_feed GROUP BY category',[]),
    ('SELECT * FROM personal_feed WHERE archived=0 AND category=? AND (sort_time<? OR (sort_time=? AND key>?)) ORDER BY sort_time DESC,key LIMIT ?', ['tasks',2460000,2460000,'task:x',51]),
    ('INSERT INTO notification_reads(employee_id,notification_key,read_at) SELECT ?,key,? FROM personal_feed WHERE archived=0 AND read_at IS NULL AND category=? ON CONFLICT(employee_id,notification_key) DO NOTHING',['employee','2026-11-27T00:00:00Z','tasks']),
    ('INSERT INTO notification_reads(employee_id,notification_key,read_at) SELECT ?,v.key,? FROM personal_feed v WHERE v.key=? LIMIT 1 ON CONFLICT(employee_id,notification_key) DO NOTHING RETURNING notification_key',['employee','2026-11-27T00:00:00Z','task:x']),
    ('SELECT key FROM personal_feed WHERE key=?',['task:x'])]:
    c.execute(feed+' '+suffix,flags+params).fetchall()
print('Notification SQL under Cloudflare-style limits: OK (6 statements)')
