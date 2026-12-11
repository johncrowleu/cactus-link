import {deviceLabel} from './session-management.mjs';
import {readPolicy,enabled,enforceCompanyPolicy,applyModuleScopePolicy} from './access-policy.mjs';
import {verifyPasswordRecord} from './password-modern.mjs';
import {hex,sha256} from './legacy-password.mjs';

const SESSION = '__Host-cactus_session';
const SESSION_MAX_SECONDS = 30 * 24 * 60 * 60;
const ATTEMPT_WINDOW = 15 * 60 * 1000;
const vlMonth = new Intl.DateTimeFormat('sv-SE', {year:'numeric',month:'2-digit',timeZone:'Asia/Vladivostok'});
const badLogin = 'Проверь логин и пароль.';
const lockedLogin = 'Вход заблокирован после трёх неверных попыток. Обратись к администратору.';

function cookie(value, seconds) {
  return `${SESSION}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
}

function tokenFrom(request) {
  const values = (request.headers.get('cookie') || '').split(';')
    .map(value => value.trim())
    .filter(value => value.startsWith(SESSION+'='));
  if (values.length !== 1) return null;
  const token = values[0].slice(SESSION.length+1);
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

export function principal(row) {
  const rootOwner=row.role_key==='owner';
  const entries=JSON.parse(row.acl_entries||'[]');
  const stored=readPolicy(row.role_key,[...(row.can_documents?['documents.use']:[]),...(row.can_revision||row.leads_department?['revision.manage']:[])],entries);
  const admin=rootOwner||row.role_key==='administrator';
  const managedDepartments=row.role_key==='manager'?JSON.parse(row.managed_departments||'[]'):[];
  const permits=key=>admin||!entries.includes('acl:module:deny:'+key)&&(entries.includes('acl:module:allow:'+key)||!entries.includes('acl:base-deny:'+key));
  const manages=row.role_key==='manager'&&managedDepartments.length>0;
  const policy=applyModuleScopePolicy(row.role_key,enforceCompanyPolicy(row.role_key,stored,managedDepartments,row.department_id),entries);
  return {
    id: row.employee_id,accountId:row.id,authVersion:row.auth_version,
    roleKey:row.role_key,
    leadsDepartment:manages,managedDepartments,canManageAccounts:admin||policy.scopes['accounts.manage']!=='none',canManageAccess:admin||policy.scopes['access.manage']!=='none',canTransport:true,
    name: row.display_name,
    warehouse: row.warehouse,
    revisionWarehouses:manages&&permits('revision.manage')?JSON.parse(row.revision_warehouses??'[]'):[],
    department: row.department,
    departmentId:row.department_id,
    role: admin ? 'admin' : manages ? 'manager' : 'employee',
    policy,
    hrReadAll: admin,
    owner:admin,rootOwner,
    corporateReadAll: admin,
    canTasks: permits('tasks.read'),
    canTasksWrite: permits('tasks.read')&&permits('tasks.write'),
    canCheckRevisions:permits('revision.check')&&(row.role_key==='controller'||Boolean(row.can_check_revision)),
    canVacationRequest: permits('vacation.request_change'),
    canDocs: policy.scopes['documents.generate']!=='none'||policy.scopes['documents.print']!=='none',
    canDirectory:policy.scopes['directory.read']!=='none',
    canEvents: permits('events.read')&&(admin||manages||Boolean(row.can_events)),
    canChat: permits('chat.use'),
    canQuiz: permits('quiz.use')||policy.scopes['quiz.manage']!=='none',
    canQuizTake: permits('quiz.use'),
    canQuizManage: admin || policy.scopes['quiz.manage']!=='none',
    theme: row.theme ?? null
  };
}

export const accessProjection = `
  a.id, a.employee_id, a.role_key, a.auth_version,
  (SELECT json_group_array(permission_key) FROM permission_overrides WHERE account_id=a.id AND allowed=1 AND permission_key LIKE 'acl:%') AS acl_entries, coalesce(nullif((SELECT trim(coalesce(t.surname,'')||' '||coalesce(t.first_name,'')||' '||coalesce(t.patronymic,'')) FROM employee_personnel t WHERE t.employee_id=e.id),''),CASE WHEN lower(trim(coalesce(a.username,'')))=lower(trim(e.display_name)) THEN 'ФИО не указано' ELSE e.display_name END) AS display_name, e.warehouse, e.department, e.department_id, p.theme, EXISTS(SELECT 1 FROM departments d WHERE d.active=1 AND d.leader_id=e.id) AS leads_department, EXISTS(SELECT 1 FROM transport_vehicles v WHERE v.employee_id=e.id) AS can_transport,
  EXISTS(SELECT 1 FROM quiz_jobs j WHERE j.employee=e.id) AS has_quiz_assignment,
  coalesce((SELECT allowed FROM permission_overrides WHERE account_id=a.id AND permission_key='quiz.use'),0) AS can_quiz,
  coalesce((SELECT allowed FROM permission_overrides WHERE account_id=a.id AND permission_key='quiz.manage'),0) AS can_quiz_manage,
  coalesce((SELECT allowed FROM permission_overrides WHERE account_id=a.id AND permission_key='revision.manage'),0) AS can_revision,
  (WITH RECURSIVE children(id) AS (SELECT id FROM departments WHERE active=1 AND leader_id=e.id UNION SELECT d.id FROM departments d JOIN children c ON d.parent_id=c.id WHERE d.active=1) SELECT json_group_array(id) FROM children) AS managed_departments,
  CASE WHEN a.role_key='manager' THEN (WITH RECURSIVE children(id) AS (
      SELECT id FROM departments WHERE active=1 AND leader_id=e.id
      UNION SELECT d.id FROM departments d JOIN children c ON d.parent_id=c.id WHERE d.active=1
    ), warehouse_set(warehouse) AS (
      SELECT subordinate.warehouse FROM employees subordinate JOIN children c ON c.id=subordinate.department_id
        WHERE subordinate.active=1 AND subordinate.warehouse<>''
    ) SELECT json_group_array(warehouse) FROM warehouse_set) END AS revision_warehouses,
  coalesce((SELECT allowed FROM permission_overrides WHERE account_id=a.id AND permission_key='revision.check'),0) AS can_check_revision,
  coalesce((SELECT allowed FROM permission_overrides WHERE account_id=a.id AND permission_key='tasks.read'),0) AS can_tasks_read,
  coalesce((SELECT allowed FROM permission_overrides WHERE account_id=a.id AND permission_key='tasks.write'),0) AS can_tasks_write,
  coalesce((SELECT allowed FROM permission_overrides WHERE account_id=a.id AND permission_key='events.read'),0) AS can_events,
  coalesce((SELECT allowed FROM permission_overrides WHERE account_id=a.id AND permission_key='documents.use'),0) AS can_documents,
  coalesce((SELECT allowed FROM permission_overrides WHERE account_id=a.id AND permission_key='vacation.request_change'),0) AS can_vacation_request
`;

// Scheduled work resolves the current account, never a cached administrator role.
export async function activePrincipal(db,employee){
 const row=await db.prepare(`SELECT ${accessProjection} FROM accounts a JOIN employees e ON e.id=a.employee_id LEFT JOIN preferences p ON p.user_id=e.id WHERE a.employee_id=? AND a.active=1 AND e.active=1 AND EXISTS(SELECT 1 FROM password_records w WHERE w.account_id=a.id)`).bind(employee).first();
 return row?principal(row):null;
}

export async function signedIn(request, db, time = Date.now(), seenInterval=300000) {
  const token = tokenFrom(request);
  if (!token) return null;
  const sessionHash=await sha256(token);
  const row = await db.prepare(`SELECT ${accessProjection}, s.issued_at, s.expires_at, d.last_seen
    FROM sessions s LEFT JOIN session_devices d ON d.token_hash=s.token_hash JOIN accounts a ON a.id=s.account_id JOIN employees e ON e.id=a.employee_id
    LEFT JOIN preferences p ON p.user_id=e.id
    WHERE s.token_hash=? AND s.revoked=0 AND s.expires_at>? AND s.auth_version=a.auth_version
      AND a.active=1 AND e.active=1 AND EXISTS(SELECT 1 FROM password_records w WHERE w.account_id=a.id)`)
    .bind(sessionHash,time).first();
  if (!row || !Number.isSafeInteger(row.issued_at) || !Number.isSafeInteger(row.expires_at) || row.issued_at>time || row.expires_at<=time || vlMonth.format(row.issued_at) !== vlMonth.format(time)) return null;
  if(row.last_seen!=null&&row.last_seen<=time-seenInterval)await db.prepare('UPDATE session_devices SET last_seen=? WHERE token_hash=? AND last_seen<=? RETURNING public_id').bind(time,sessionHash,time-seenInterval).first();
  return {...principal(row),sessionHash};
}

export async function attemptBudget(request,db,scope,identifier,time=Date.now(),accountCap=5) {
  const source = request.headers.get('cf-connecting-ip') || 'local';
  const slot = Math.floor(time/ATTEMPT_WINDOW);
  const keys=await Promise.all([sha256(scope+':account:'+identifier),sha256(scope+':source:'+source)]);
  const attempt = db.prepare(`INSERT INTO login_limits VALUES (?,?,1)
    ON CONFLICT(key,window) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits`);
  const [accountLimit,sourceLimit] = await db.batch([
    attempt.bind(keys[0],slot,accountCap),
    attempt.bind(keys[1],slot,50)
  ]);
  return {allowed:!!accountLimit.results.length&&!!sourceLimit.results.length,accountKey:keys[0],slot};
}

export async function signIn(request, db, input, time = Date.now(), allowSynthetic=false,passwordOptions={}) {
  const identifier = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = input.password;
  if (!/^[a-z0-9@_.+\-]{1,254}$/.test(identifier) || typeof password !== 'string' || !password || password.length>200) {
    return {status:401,error:badLogin};
  }
  const loginColumn = identifier.includes('@') ? 'a.email' : 'a.username';
  const row = await db.prepare(`SELECT ${accessProjection}, w.scheme, w.salt, w.rounds, w.hash, (SELECT locked_at FROM account_login_locks WHERE account_id=a.id) AS locked_at
    FROM accounts a JOIN employees e ON e.id=a.employee_id JOIN password_records w ON w.account_id=a.id
    LEFT JOIN preferences p ON p.user_id=e.id
    WHERE a.active=1 AND e.active=1 AND ${loginColumn}=?`).bind(identifier).first();
  if(row?.locked_at!=null)return {status:423,error:lockedLogin};
  const budget=await attemptBudget(request,db,'login',identifier,time);
  if(!budget.allowed)return {status:429,error:'Слишком много попыток. Попробуй позже.'};
  const fallback={scheme:'cl21-pbkdf2',salt:'cactus-absent-account-v24',rounds:16000,hash:'0'.repeat(64)};
  const valid=await verifyPasswordRecord(password,row??fallback,allowSynthetic,passwordOptions);
  if(!valid||!row){
    if(!row)return {status:401,error:badLogin};
    const failed=await db.prepare(`INSERT INTO account_login_locks(account_id,failures,locked_at)
      SELECT id,1,NULL FROM accounts WHERE id=? AND auth_version=? AND active=1
      ON CONFLICT(account_id) DO UPDATE SET failures=min(3,failures+1),locked_at=CASE WHEN failures>=2 THEN coalesce(locked_at,?) ELSE NULL END
      RETURNING failures,locked_at`).bind(row.id,row.auth_version,time).first();
    return failed?.locked_at!=null?{status:423,error:lockedLogin}:{status:401,error:badLogin};
  }
  return issueSession(request,db,row,budget,time);
}

// Both authentication methods issue the same session, with the same account/version guard.
export async function issueSession(request,db,row,budget,time=Date.now(),passkeyId=null) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  const sessionHash=await sha256(token);
  const [session] = await db.batch([
    db.prepare(`INSERT INTO sessions (token_hash,account_id,auth_version,issued_at,expires_at)
      SELECT ?,a.id,a.auth_version,?,? FROM accounts a JOIN employees e ON e.id=a.employee_id
      WHERE a.id=? AND a.auth_version=? AND a.active=1 AND e.active=1 AND NOT EXISTS(SELECT 1 FROM account_login_locks l WHERE l.account_id=a.id AND l.locked_at IS NOT NULL) ${passkeyId?'AND EXISTS(SELECT 1 FROM passkey_credentials k WHERE k.id=? AND k.account_id=a.id)':''} RETURNING account_id`)
      .bind(sessionHash,time,time+SESSION_MAX_SECONDS*1000,row.id,row.auth_version,...(passkeyId?[passkeyId]:[])),
    ...(passkeyId?[db.prepare('INSERT INTO passkey_sessions(token_hash,credential_id) SELECT token_hash,? FROM sessions WHERE token_hash=?').bind(passkeyId,sessionHash)]:[]),
    db.prepare('UPDATE session_devices SET device=? WHERE token_hash=? RETURNING public_id').bind(deviceLabel(request),sessionHash),
    db.prepare('DELETE FROM account_login_locks WHERE account_id=? AND locked_at IS NULL AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=?)').bind(row.id,sessionHash),
    db.prepare('DELETE FROM login_limits WHERE (key=? AND window=?) OR window<?').bind(budget.accountKey,budget.slot,budget.slot-2)
  ]);
  if (!session.results.length) {const lock=await db.prepare("SELECT locked_at FROM account_login_locks WHERE account_id=?").bind(row.id).first();return lock?.locked_at!=null?{status:423,error:lockedLogin}:{status:401,error:badLogin};}
  return {status:200,user:principal(row),cookie:cookie(token,SESSION_MAX_SECONDS)};
}

export async function signOut(request, db) {
  const token = tokenFrom(request);
  if(token) await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(token)).run();
  return cookie('',0);
}
