import {RequestError} from '../core/http.mjs';

// Either walk backwards through history or walk forwards after a known message.
// A global sequence can contain gaps belonging to other conversations.
export function chatPage(params){
  const parse=(key,fallback,min)=>{
    if(!params.has(key))return fallback;
    const raw=params.get(key),value=Number(raw);
    if(!/^\d+$/.test(raw)||!Number.isSafeInteger(value)||value<min)
      throw new RequestError(422,'Некорректная страница переписки.');
    return value;
  };
  const before=parse('before',Number.MAX_SAFE_INTEGER,1);
  const after=parse('after',0,0);
  if(params.has('before')&&params.has('after'))throw new RequestError(422,'Выбери направление просмотра переписки.');
  return {before,after,ascending:params.has('after')};
}
export function chatPageResult(rows,ascending){
  const more=rows.length>40;
  const messages=rows.slice(0,40);
  if(!ascending)messages.reverse();
  return {messages,before:!ascending&&more?messages[0].seq:null,
    after:ascending&&more?messages.at(-1).seq:null};
}
