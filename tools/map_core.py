"""Verify and map V23/V22 workbook rows into a new private local SQLite snapshot."""

import argparse
import calendar
import hashlib
import os
import sqlite3
from collections import Counter
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent


def stamp(value):
    if value in (None, ''):
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        value = datetime.combine(value, datetime.min.time())
    if isinstance(value, datetime):
        return value.isoformat()
    raw = str(value).strip()
    try:
        return datetime.fromisoformat(raw.replace('Z', '+00:00')).isoformat()
    except ValueError:
        try:
            return datetime.strptime(raw, '%d.%m.%Y').isoformat()
        except ValueError:
            return None


def word(value):
    return '' if value is None else str(value).strip()


def number(value):
    try:
        n = Decimal(word(value).replace(' ', '').replace('\u00a0', '').replace(',', '.'))
        if n.is_finite():
            return n
    except InvalidOperation:
        pass
    return None


def scaled(value, multiplier, maximum=None):
    n = number(value)
    if n is None or maximum is not None and not 0 <= n <= maximum:
        return None
    return int((n * multiplier).to_integral_value(rounding=ROUND_HALF_UP))


class Snapshot:
    def __init__(self, book):
        self.book = book
        self.gaps = Counter()

    def rows(self, name, fields):
        if name not in self.book:
            self.gaps['missing sheet: '+name] += 1
            return
        iterator = self.book[name].values
        headers = next(iterator, ())
        required = set(fields)
        if not required.issubset(headers):
            self.gaps['unexpected columns: '+name] += 1
            return
        for row in iterator:
            if any(value not in (None, '') for value in row):
                yield dict(zip(headers, row))

    def unique(self, records, key, label):
        items = {}
        for record in records:
            identifier = key(record)
            if not identifier:
                self.gaps[label+': missing ID'] += 1
            elif identifier in items:
                self.gaps[label+': duplicate ID'] += 1
            else:
                items[identifier] = record
        return items

    def transfer(self, db):
        people = self.unique(self.rows('CACTUS Сотрудники', ['ID', 'ФИО', 'Статус']), lambda row: word(row['ID']), 'employee')
        departments = self.unique(self.rows('CACTUS Отделы', ['ID', 'Название', 'Активен']), lambda row: word(row['ID']), 'department')
        positions = self.unique(self.rows('CACTUS Оргструктура', ['Сотрудник ID', 'Отдел ID']), lambda row: word(row['Сотрудник ID']), 'org')
        db.executemany('INSERT INTO employees(id,display_name,active,position_genitive) VALUES (?,?,?,?)', (
            (key, word(r['ФИО']), int(r['Статус']=='Активен'), '') for key,r in people.items()
        ))
        def day(row,field):
            value=stamp(row.get(field))
            return value[:10] if value else None
        for person,row in people.items():
            probation=scaled(row.get('Испытательный срок (мес.)'),1,24)
            db.execute('INSERT INTO employee_personnel VALUES (?,?,?,?,?,?,?,?,?,?,?)',(
                person,word(row.get('Фамилия')),word(row.get('Имя')),word(row.get('Отчество')),word(row.get('Должность')),
                word(row.get('Телефон')),day(row,'Дата рождения'),day(row,'Дата приёма'),probation,
                day(row,'Окончание испытательного срока'),day(row,'Дата деактивации')
            ))
        labels = {}
        for key,row in departments.items():
            label = word(row['Название'])
            if not label or label in labels.values():
                self.gaps['department: invalid name'] += 1
                continue
            leader = word(row.get('Руководитель ID'))
            if leader and leader not in people:
                self.gaps['department: missing leader'] += 1
            db.execute('INSERT INTO departments(id,name,leader_id,active) VALUES (?,?,?,?)',
                       (key, label, leader if leader in people else None,
                        int(row['Активен'] in (True, 'TRUE', 'Да'))))
            labels[key]=label
        for key in labels:
            parent=word(departments[key].get('Родительский отдел ID'))
            if not parent:
                continue
            if parent not in labels:
                self.gaps['department: missing parent'] += 1
                continue
            try:
                db.execute('UPDATE departments SET parent_id=? WHERE id=?',(parent,key))
            except sqlite3.IntegrityError:
                self.gaps['department: hierarchy conflict'] += 1
        for person,row in positions.items():
            department=word(row['Отдел ID'])
            if person not in people or department and department not in labels:
                self.gaps['org: missing reference'] += 1
                continue
            # '' individual warehouse is intentional. Legacy organization departments may be offices.
            db.execute('UPDATE employees SET department_id=?,department=? WHERE id=?',
                       (department or None,labels.get(department,''),person))
        self.time_and_pay(db,people)
        self.archive(db,labels)

    def time_and_pay(self,db,people):
        required=['Год','Месяц','Employee ID']
        historical={}
        for row in self.rows('CACTUS ТабельДанные',required+['ФИО']):
            person,name=word(row['Employee ID']),word(row['ФИО'])
            if person not in people and person and name:
                historical.setdefault(person,set()).add(name)
        for person,names in historical.items():
            if len(names)!=1:
                self.gaps['timesheet: ambiguous historical employee']+=1
                continue
            db.execute('INSERT INTO employees(id,display_name,active) VALUES (?,?,0)',(person,next(iter(names))))
            people[person]=None
        for sheet,is_time in [('CACTUS ТабельДанные',True),('CACTUS Зарплата',False)]:
            periods = set()
            for row in self.rows(sheet,required):
                person=word(row['Employee ID'])
                try:
                    year,month=int(row['Год']),int(row['Месяц'])
                    days=calendar.monthrange(year,month)[1]
                except (ValueError,TypeError,OverflowError):
                    self.gaps[sheet+': invalid period']+=1
                    continue
                period=f'{year:04}-{month:02}'
                key=person,period
                if person not in people or key in periods:
                    self.gaps[sheet+': missing employee or duplicate period']+=1
                    continue
                periods.add(key)
                if not is_time:
                    amounts=tuple(scaled(row.get(field),100) for field in ['Начислено','Аванс','К выплате'])
                    if amounts[0] is None:
                        if any(x is not None for x in amounts[1:]):
                            self.gaps[sheet+': missing gross amount']+=1
                        continue
                    db.execute('INSERT INTO salary_history(employee_id,month,cents,advance_cents,payout_cents) VALUES (?,?,?,?,?)',
                               (person,period,*amounts))
                    continue
                for day in range(1,days+1):
                    value=row.get(day,row.get(str(day)))
                    if value in (None,''):
                        continue
                    mark=word(value).upper()
                    minutes=0 if mark in ('Б','К','О','ОТ') else scaled(value,60,24)
                    if minutes is None:
                        self.gaps[sheet+': invalid daily entry']+=1
                        continue
                    db.execute('INSERT INTO time_entries(employee_id,day,minutes,mark) VALUES (?,?,?,?)',
                               (person,f'{period}-{day:02}',minutes,mark if mark in ('Б','К','О','ОТ') else ''))

    def archive(self,db,labels):
        main=self.unique(self.rows('CACTUS Ревизии',['ID','Название','Статус','Создано']),
                         lambda row:word(row['ID']),'revision')
        hidden=self.unique(self.rows('CACTUS РевизииСкрытые',['Ревизия ID','Состояние','Изменено']),
                           lambda row:word(row['Ревизия ID']),'hidden revision')
        for key in main.keys()|hidden.keys():
            r=main.get(key,{})
            h=hidden.get(key,{})
            created=stamp(r.get('Создано')) or stamp(h.get('Изменено'))
            if not created:
                self.gaps['revision: absent date']+=1
            warehouse=word(r.get('Имя склада')) or labels.get(word(r.get('Отдел ID') or h.get('Подразделение ID')),'')
            state=word(h.get('Состояние') or r.get('Статус'))
            db.execute('INSERT INTO legacy_revision_catalog VALUES (?,?,?,?,?,?,0,?)',
                       (key,word(r.get('Название')) or 'Ревизия '+key,warehouse,state,created or '',
                        stamp(r.get('Завершено')),'Ведомости в этом снимке не импортированы.'))


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('workbook',type=Path)
    cli.add_argument('database',type=Path)
    args=cli.parse_args()
    source=args.workbook.resolve()
    target=args.database.resolve()
    if ROOT/'public' in target.parents or ROOT/'dist' in target.parents:
        raise SystemExit('Private snapshot cannot be placed in public or dist.')
    sha=hashlib.sha256(source.read_bytes()).hexdigest()
    if target.exists():
        with sqlite3.connect(f'{target.as_uri()}?mode=ro',uri=True) as db:
            if db.execute('SELECT 1 FROM import_runs WHERE id=? AND state=?',(sha,'verified')).fetchone():
                print('Already verified; no changes.')
                return
        raise SystemExit('A different snapshot already exists; choose an empty destination.')
    target.parent.mkdir(parents=True,exist_ok=True)
    descriptor=os.open(target,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    os.close(descriptor)
    try:
        with sqlite3.connect(target) as db:
            db.execute('PRAGMA foreign_keys=ON')
            for file in sorted((ROOT/'migrations').glob('*.sql')):
                db.executescript(file.read_text())
            with source.open('rb') as stream:
                workbook=load_workbook(stream,read_only=True,data_only=True)
                snapshot=Snapshot(workbook)
                snapshot.transfer(db)
            if db.execute('PRAGMA foreign_key_check').fetchone() or db.execute('PRAGMA integrity_check').fetchone()!=('ok',):
                raise ValueError('Snapshot integrity check failed.')
            tables=('employees','departments','time_entries','salary_history','legacy_revision_catalog')
            counts={table:db.execute('SELECT count(*) FROM '+table).fetchone()[0] for table in tables}
            result='staged' if snapshot.gaps else 'verified'
            db.execute('INSERT INTO import_runs VALUES (?,?,?,?,?)',
                       (sha,'V23-core-workbook',sha,datetime.now(timezone.utc).isoformat(),result))
            print({'state':result,'mapped':counts,'gaps':dict(snapshot.gaps)})
    except BaseException:
        target.unlink(missing_ok=True)
        raise


if __name__=='__main__':
    main()
