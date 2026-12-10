import {arithmetic} from '../../public/arithmetic.mjs';

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function fail(status, message) { throw new RequestError(status, message); }
function text(value, name, max=160) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (!result || result.length > max || /[\u0000-\u001f]/.test(result)) fail(422, `Проверь поле «${name}».`);
  return result;
}
function optional(value, name) { return value == null || value === '' ? '' : text(value, name); }
function quantity(value) {
  const input = String(value ?? '').trim();
  if (input.length > 80 || !/^\d+(?:[.,]\d{1,3})?(?:\s*[+−-]\s*\d+(?:[.,]\d{1,3})?)*$/.test(input)) fail(422, 'Укажи количество числом или выражением с + и −.');
  const terms = input.replace(/\s/g, '').match(/[+−-]?\d+(?:[.,]\d+)?/g);
  let total = 0;
  for (let part of terms) {
    const sign = part[0] === '-' || part[0] === '−' ? -1 : 1;
    part = part.replace(/^[+−-]/, '');
    const [whole, fraction = ''] = part.split(/[.,]/);
    const milli = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
    if (!Number.isSafeInteger(milli) || milli > 1e12) fail(422, 'Число слишком большое.');
    total += sign * milli;
  }
  if (!Number.isSafeInteger(total) || total < 0 || total > 1e12) fail(422, 'Итоговое количество должно быть неотрицательным.');
  return total;
}
function computedQuantity(value){
 const result=arithmetic(value),scaled=result?.scaled(3);if(scaled==null||scaled<0||scaled>1e12)fail(422,'Укажи неотрицательное число или выражение (+ − × ÷), до 3 знаков после запятой.');return scaled;
}
function expectedStock(value) {
  const input=String(value??'').trim();
  if(!/^-?\d+(?:[.,]\d{1,3})?$/.test(input))fail(422,'Укажи остаток по учёту числом.');
  return input.startsWith('-')?-quantity(input.slice(1)):quantity(input);
}
function now() { return new Date().toISOString(); }
function json(body, status=200, headers={}) {
  return new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff', ...headers}});
}
function stmt(db, sql, ...values) { return db.prepare(sql).bind(...values); }
async function all(db, sql, ...values) { return (await stmt(db, sql, ...values).all()).results; }
async function first(db, sql, ...values) { return stmt(db, sql, ...values).first(); }
async function body(req,maxBytes=500000) {
  if (!(req.headers.get('content-type') || '').startsWith('application/json')) fail(415, 'Нужен формат JSON.');
  const length=Number(req.headers.get('content-length'));
  if(Number.isFinite(length)&&length>maxBytes)fail(413,'Слишком большой запрос.');
  // Limit actual UTF-8 bytes even when Content-Length is omitted or misleading.
  const reader = req.body?.getReader();
  let size = 0;
  const decoder = new TextDecoder('utf-8', {fatal:true});
  const chunks = [];
  if (reader) {
    try {
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) { await reader.cancel().catch(()=>{}); fail(413, 'Слишком большой запрос.'); }
        chunks.push(decoder.decode(value,{stream:true}));
      }
      chunks.push(decoder.decode());
    } catch (e) {
      if (e instanceof RequestError) throw e;
      fail(400, 'Некорректные данные запроса.');
    } finally { reader.releaseLock(); }
  }
  const raw = chunks.join('');
  if (size > maxBytes) fail(413, 'Слишком большой запрос.');
  try { const parsed = JSON.parse(raw); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed; }
  catch {}
  fail(400, 'Некорректные данные запроса.');
}

export {RequestError,fail,text,optional,quantity,computedQuantity,expectedStock,now,json,stmt,all,first,body};
