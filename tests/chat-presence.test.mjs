import test from 'node:test';
import assert from 'node:assert/strict';
import {presenceLabel} from '../public/chat-presence.mjs';
const now=Date.parse('2026-12-01T04:30:00Z');
test('Presence labels use real timestamps and the application time zone',()=>{
 assert.deepEqual(presenceLabel({online:true,last_seen:now-60000,server_now:now}),{text:'В сети',online:true});
 assert.deepEqual(presenceLabel({online:false,last_seen:now-3600000,server_now:now}),{text:'Был(а) в сети сегодня в 13:30',online:false});
 assert.equal(presenceLabel({online:false,last_seen:now-86400000,server_now:now}).text,'Был(а) в сети вчера в 14:30');
 assert.equal(presenceLabel({online:true,last_seen:now-180000,server_now:now}).online,false);
 assert.equal(presenceLabel({online:false,last_seen:null,server_now:now}).text,'Последний вход неизвестен');
});
