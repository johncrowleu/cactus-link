import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const migrations=readdirSync('migrations').filter(x=>x.endsWith('.sql')).sort();
const latest='0061_employee_canonical_name.sql';
test('migration corrects old name, maintains current personnel names, preserves username and IDs',()=>{
 const db=new DatabaseSync(':memory:');try{
 db.exec('PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON;');
 for(const name of migrations.filter(x=>x<latest))db.exec(readFileSync('migrations/'+name,'utf8'));
 db.exec("INSERT INTO employees(id,display_name,active) VALUES('emp','login13',1),('legacy','Ранее введённое имя',1); INSERT INTO accounts(id,employee_id,email,role_key,username,active) VALUES('account','emp','test@example.org','employee','login13',1); INSERT INTO employee_personnel(employee_id,surname,first_name,patronymic) VALUES('emp','Иванов','Иван','Иванович'),('legacy','','','');");
 db.exec(readFileSync('migrations/'+latest,'utf8'));
 const name=id=>db.prepare('SELECT display_name FROM employees WHERE id=?').get(id).display_name;
 assert.equal(name('emp'),'Иванов Иван Иванович');assert.equal(name('legacy'),'Ранее введённое имя');
 db.exec("UPDATE accounts SET username='changed13' WHERE employee_id='emp'; UPDATE employees SET display_name='changed13' WHERE id='emp';");assert.equal(name('emp'),'Иванов Иван Иванович');
 db.exec("UPDATE employee_personnel SET surname='Петров',patronymic='' WHERE employee_id='emp';");assert.equal(name('emp'),'Петров Иван');assert.equal(db.prepare("SELECT username FROM accounts WHERE id='account'").get().username,'changed13');
 db.exec("INSERT INTO employees(id,display_name,active) VALUES('new','new_login',1); INSERT INTO employee_personnel(employee_id,surname,first_name) VALUES('new','Сидорова','Анна');");assert.equal(name('new'),'Сидорова Анна');
 assert.equal(db.prepare("SELECT value FROM app_meta WHERE key='schema_version'").get().value,'57');
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 }finally{db.close();}
});
