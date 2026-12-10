import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable,Writable} from 'node:stream';
import {readB2Keys} from '../tools/b2-key-input.mjs';
const id='005123456789abcdef0000001';
function fake(text){let log='';return {input:Readable.from([text]),output:new Writable({write(chunk,enc,cb){log+=chunk;cb();}}),log:()=>log};}
test('pasted CRLF lines and surrounding spaces',async()=>{const f=fake('  '+id+' \r\n  sample-application-key_123  \r\n');assert.deepEqual(await readB2Keys(f.input,f.output),{id,key:'sample-application-key_123'});});
test('reject Master ID and retry invalid fields without losing next line',async()=>{const f=fake('bad\n123456789abc\n'+id+'\n\nabc def\nvalid-key\n');assert.deepEqual(await readB2Keys(f.input,f.output),{id,key:'valid-key'});assert.equal((f.log().match(/keyID: /g)||[]).length,5);assert.match(f.log(),/Master Key ID/);assert.match(f.log(),/Invalid applicationKey/);});
test('EOF before both keys rejects instead of saving',async()=>{const f=fake(id+'\n');await assert.rejects(readB2Keys(f.input,f.output),/Input cancelled/);});
