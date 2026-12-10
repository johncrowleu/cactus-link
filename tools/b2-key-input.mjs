import {createInterface} from 'node:readline';

// Cooked input, no custom terminal/raw mode: ordinary console paste and visible input.
export async function readB2Keys(input=process.stdin,output=process.stdout){
 const rl=createInterface({input,output,terminal:false,crlfDelay:Infinity});
 const lines=rl[Symbol.asyncIterator]();
 rl.on('SIGINT',()=>rl.close());
 async function ask(label,valid,hint){
  for(;;){
   output.write(label+': ');
   const next=await lines.next();
   if(next.done)throw Error('Input cancelled. Run 07_SETUP_B2.bat again.');
   const value=next.value.trim();
   if(valid(value))return value;
   output.write(hint+' Try again.\n');
  }
 }
 try{
  const id=await ask('keyID',v=>/^[a-zA-Z0-9_-]{8,100}$/.test(v)&&!(/^[a-fA-F0-9]{12}$/.test(v)),'Invalid keyID: use the ID of the bucket-scoped application key, not the 12-character Master Key ID.');
  const key=await ask('applicationKey',v=>v.length>0&&v.length<=100&&!/[^\x21-\x7e]/.test(v),'Invalid applicationKey: paste only the value from Backblaze.');
  return {id,key};
 }finally{rl.close();}
}
