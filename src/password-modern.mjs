import {pbkdf2} from 'node:crypto';
import {deriveLegacy,hex,sameHex} from './legacy-password.mjs';
import {RequestError} from './core/http.mjs';

export const modernScheme='pbkdf2-sha256';
export const modernRounds=600000; // original format, retained for compatibility
export const cloudScheme='pbkdf2-sha256-pepper-v1';
export const cloudRounds=100000;
const enc=new TextEncoder();
// Separate Worker secret; never store it with the password records in D1.
async function cloudDigest(password,salt,pepper){
  if(typeof pepper!=='string'||!/^[a-f0-9]{64}$/.test(pepper))
    throw new RequestError(503,'Настройка защиты паролей недоступна. Обратись к администратору.');
  const secret=Uint8Array.from(pepper.match(/../g),v=>parseInt(v,16));
  const key=await crypto.subtle.importKey('raw',secret,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const input=hex(await crypto.subtle.sign('HMAC',key,enc.encode('CACTUS LINK password v1\0'+password)));
  return deriveLegacy(input,salt,cloudRounds);
}
// Dedicated synthetic TEST only. Same native KDF cost as the existing test seed.
export const testScheme='pbkdf2-sha256-synthetic-v1';
export const testRounds=16000;
export function modernPassword(password,min=4){
  return typeof password==='string'&&Array.from(password).length>=min&&password.length<=200;
}
function modernDigest(password,salt){
  return new Promise((resolve,reject)=>pbkdf2(password,salt,modernRounds,32,'sha256',
    (error,bytes)=>error?reject(error):resolve(bytes.toString('hex'))));
}
export async function newPasswordRecord(password,min=4,options={}){
  if(!modernPassword(password,min))throw new Error('Invalid new password');
  const salt=hex(crypto.getRandomValues(new Uint8Array(24)));
  if(options.synthetic===true)return {scheme:testScheme,rounds:testRounds,salt,hash:await deriveLegacy(password,salt,testRounds)};
  if(options.cloud||options.pepper)return {scheme:cloudScheme,rounds:cloudRounds,salt,hash:await cloudDigest(password,salt,options.pepper)};
  return {scheme:modernScheme,rounds:modernRounds,salt,hash:await modernDigest(password,salt)};
}
export async function verifyPasswordRecord(password,record,allowSynthetic=false,options={}){
  if(!record||typeof password!=='string'||!password||password.length>200)return false;
  if(record.scheme===testScheme)return allowSynthetic===true&&record.rounds===testRounds&&/^[a-f0-9]{48}$/.test(record.salt)&&sameHex(await deriveLegacy(password,record.salt,testRounds),record.hash);
  if(record.scheme==='cl21-pbkdf2')return sameHex(await deriveLegacy(password,record.salt,record.rounds),record.hash);
  if(record.scheme===cloudScheme&&record.rounds===cloudRounds&&/^[a-f0-9]{48}$/.test(record.salt))return sameHex(await cloudDigest(password,record.salt,options.pepper),record.hash);
  if(record.scheme===modernScheme&&record.rounds===modernRounds&&/^[a-f0-9]{48}$/.test(record.salt)){
    return sameHex(await modernDigest(password,record.salt),record.hash);
  }
  return false;
}
