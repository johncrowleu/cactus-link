import {randomBytes,pbkdf2Sync,createHash} from 'node:crypto';
import {testScheme,testRounds} from '../src/password-modern.mjs';
const OWNER='demo-v24-account-owner';
const quote=v=>"'"+String(v).replaceAll("'","''")+"'";
export function ownerResetSql(password){
 if(typeof password!=='string'||Array.from(password).length<4||password.length>200||/[\u0000-\u001f\u007f]/.test(password))throw Error('TEST password must have 4–200 characters, no control characters');
 const salt=randomBytes(24).toString('hex');
 const hash=pbkdf2Sync(password,salt,testRounds,32,'sha256').toString('hex');
 const guard="(SELECT value FROM app_meta WHERE key='manual_synthetic_test')='manual-v1' AND (SELECT value FROM app_meta WHERE key='schema_version')='58' AND NOT EXISTS(SELECT 1 FROM import_runs) AND NOT EXISTS(SELECT 1 FROM employees WHERE substr(id,1,9)<>'demo-v24-') AND NOT EXISTS(SELECT 1 FROM accounts WHERE substr(id,1,9)<>'demo-v24-' OR substr(employee_id,1,9)<>'demo-v24-')";
 const keys=['owner','exampleowner','owner@example.invalid'].map(login=>quote(createHash('sha256').update('login:account:'+login).digest('hex'))).join(',');
 const where=`id='${OWNER}' AND employee_id='demo-v24-owner' AND role_key='owner' AND active=1 AND ${guard} AND NOT EXISTS(SELECT 1 FROM accounts WHERE username='exampleowner' AND id<>'${OWNER}')`;
 const changed=`EXISTS(SELECT 1 FROM password_records WHERE account_id='${OWNER}' AND hash=${quote(hash)})`;
 const renamed=`EXISTS(SELECT 1 FROM accounts WHERE id='${OWNER}' AND username='exampleowner' AND role_key='owner' AND active=1)`;
 return `UPDATE password_records SET scheme=${quote(testScheme)},salt=${quote(salt)},rounds=${testRounds},hash=${quote(hash)} WHERE account_id='${OWNER}' AND EXISTS(SELECT 1 FROM accounts WHERE ${where});\nUPDATE accounts SET username='exampleowner',auth_version=auth_version+1 WHERE ${where} AND ${changed};\nUPDATE employees SET display_name='exampleowner' WHERE id='demo-v24-owner' AND ${guard} AND ${changed} AND ${renamed};\nDELETE FROM sessions WHERE account_id='${OWNER}' AND ${guard} AND ${changed} AND ${renamed};\nDELETE FROM account_login_locks WHERE account_id='${OWNER}' AND ${guard} AND ${changed} AND ${renamed};\nDELETE FROM login_limits WHERE key IN (${keys}) AND ${guard} AND ${changed} AND ${renamed};\n`;
}
