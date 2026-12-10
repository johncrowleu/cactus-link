// V23 derives PBKDF2-HMAC-SHA256 using literal UTF-8 salt, not decoded hex.
const enc = new TextEncoder();
export const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
export async function sha256(value) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(value)));
}
export async function legacyPropertyKey(accessId) {
  return 'CL21_PASSWORD_' + (await sha256('cl21|' + String(accessId))).slice(0,48);
}
export async function deriveLegacy(password, salt, rounds) {
  if(typeof password !== 'string' || password.length > 200 || typeof salt !== 'string' || !salt || !Number.isInteger(rounds) || rounds < 10000 || rounds > 100000) throw new Error('Invalid legacy credential');
  const key = await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:rounds},key,256));
}
export function sameHex(a,b) {
  if(typeof a !== 'string' || typeof b !== 'string' || !/^[a-f0-9]{64}$/.test(a) || !/^[a-f0-9]{64}$/.test(b)) return false;
  let d=0; for(let i=0;i<64;i++) d |= a.charCodeAt(i)^b.charCodeAt(i); return d===0;
}
export async function verifyLegacy(password,record) {
  if(!record || record.schema!==1) return false;
  try{return sameHex(await deriveLegacy(password,record.salt,record.rounds),record.hash);}catch{return false;}
}
