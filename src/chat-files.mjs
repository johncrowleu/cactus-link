import {objectRef,objectResponse} from './storage.mjs';
import {RequestError} from './core/http.mjs';
import {hex} from './legacy-password.mjs';

export async function fileData(input,db,user){
  if(input==null)return null;
  if(input.objectId){const r=await objectRef(db,user,input.objectId,'chat');return {fileName:r.filename,mime:r.mime,hash:r.hash,buffer:new Uint8Array([0]),objectId:r.id};}
  const title=typeof input.name==='string'?input.name.trim():'';
  if(!title||title.length>160||/[\u0000-\u001f]/.test(title))throw new RequestError(422,'Проверь имя файла.');
  const fileName=title.replace(/[\\/:*?"<>|]/g,' ');
  const encoded=input.base64;
  if(typeof encoded!=='string'||encoded.length>350000||!/^[a-zA-Z0-9+/]*={0,2}$/.test(encoded)){
    throw new RequestError(422,'Вложение должно быть не больше 256 КБ.');
  }
  let buffer;
  try{buffer=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0));}
  catch{throw new RequestError(422,'Вложение повреждено.');}
  if(!buffer.length||buffer.length>256*1024)throw new RequestError(422,'Вложение должно быть не больше 256 КБ.');
  const magic=String.fromCharCode(...buffer.subarray(0,12));
  const mime=magic.startsWith('%PDF-')?'application/pdf'
    :magic.startsWith('\x89PNG\r\n\x1a\n')?'image/png'
    :buffer[0]===255&&buffer[1]===216&&buffer[2]===255?'image/jpeg':null;
  if(!mime)throw new RequestError(422,'Поддерживаются PDF, PNG и JPEG.');
  return {fileName,mime,buffer,hash:hex(await crypto.subtle.digest('SHA-256',buffer))};
}

export function attachmentResponse(file,bucket){
  if(file.object_id)return objectResponse(bucket,file.object_id,file.file_name,file.file_mime,/^(image|video|audio)\//.test(file.file_mime));
  const name=encodeURIComponent(file.file_name).replace(/['()]/g,x=>'%'+x.charCodeAt(0).toString(16));
  return new Response(file.file_content instanceof ArrayBuffer?file.file_content:Uint8Array.from(file.file_content),{headers:{
    'content-type':file.file_mime,'content-disposition':"attachment; filename*=UTF-8''"+name,
    'cache-control':'private, no-store','content-security-policy':'sandbox','x-content-type-options':'nosniff'
  }});
}
