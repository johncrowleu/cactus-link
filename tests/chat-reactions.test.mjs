import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {newReactions,reactionChoices,reactionDefinition,reactionIcon} from '../public/chat-reactions.mjs';
import {reactionEmoji} from '../src/chat-actions.mjs';
const r=(emoji,count=1,mine=false)=>({emoji,count,mine});
test('Only new or increased reactions animate; initial/history, removal, unchanged state do not',()=>{
 assert.deepEqual(newReactions(undefined,[r('seen')]),[]);
 assert.deepEqual(newReactions([],[r('seen')]),['seen']);
 assert.deepEqual(newReactions([r('seen')],[r('seen')]),[]);
 assert.deepEqual(newReactions([r('seen',2)],[r('seen')]),[]);
 assert.deepEqual(newReactions([r('seen')],[r('seen',2)]),['seen']);
 assert.deepEqual(newReactions([r('seen')],[r('seen',1,true)]),['seen']);
 assert.deepEqual(newReactions([r('seen')],[r('accepted')]),['accepted']);
 assert.deepEqual(newReactions([r('seen')],[]),[]);
});
test('Six local vector choices are allowed by server and legacy reactions still have vector symbols',()=>{
 assert.equal(reactionChoices.length,6);
 for(const id of reactionEmoji){assert.ok(reactionDefinition(id));assert.match(reactionIcon(id),/^<svg/);assert.doesNotMatch(reactionIcon(id),/<image|href=|https?:/);}
 for(const id of reactionChoices)assert.ok(reactionEmoji.includes(id));
 assert.equal(reactionIcon('__proto__'),'');assert.equal(reactionIcon('<script>'),'');
});
test('Existing reaction data survives schema 53 to 54, constraints and cleanup triggers remain',()=>{
 const db=new DatabaseSync(':memory:');try{
 const dir=new URL('../migrations/',import.meta.url);
 const files=readdirSync(dir).filter(x=>x.endsWith('.sql')&&x<='0056_chat_reaction_styles.sql').sort();
 for(const file of files.slice(0,-1))db.exec(readFileSync(new URL(file,dir),'utf8'));
 // Synthetic fixture row: existing employees are not required for this isolated preservation test.
 db.exec('PRAGMA foreign_keys=OFF');
 db.prepare('INSERT INTO chat_reactions VALUES(?,?,?,?)').run('direct','msg','emp','😂');
 db.exec(readFileSync(new URL(files.at(-1),dir),'utf8'));
 assert.equal(db.prepare("SELECT value FROM app_meta WHERE key='schema_version'").get().value,'54');
 assert.equal(db.prepare('SELECT emoji FROM chat_reactions').get().emoji,'😂');
 for(const id of reactionChoices)db.prepare('UPDATE chat_reactions SET emoji=?').run(id);
 assert.throws(()=>db.prepare('UPDATE chat_reactions SET emoji=?').run('unknown'));
 assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE 'chat_reactions_%'").get().n,4);
 }finally{db.close();}
});
