"""Validate a complete export and stage raw rows in local SQLite. No remote writes."""
import argparse, hashlib, json, sqlite3, datetime, re
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
sha=lambda b:hashlib.sha256(b).hexdigest()
def load(p):return json.loads(p.read_text(encoding='utf-8'))
def main():
    p=argparse.ArgumentParser();p.add_argument('export',type=Path);p.add_argument('output',type=Path);a=p.parse_args()
    src=a.export.resolve();out=a.output.resolve()
    if out.exists():raise SystemExit('Refusing to overwrite existing staging database')
    if ROOT/'public' in out.parents:raise SystemExit('Never write DB under public')
    m=load(src/'manifest.json');complete=load(src/'COMPLETE.json')
    if m['format']!='cactus-v23-export-v1' or complete!={'format':m['format'],'books':len(m['books'])}:raise ValueError('Incomplete export')
    chunks=[];h=hashlib.sha256((src/'manifest.json').read_bytes());seen=set()
    for bi,b in enumerate(m['books']):
        for si,s in enumerate(b['sheets']):
            files=[]
            for f in src.glob(f'b{bi}-s{si}-r*.json'):
                match=re.fullmatch(r'b\d+-s\d+-r(\d+)\.json',f.name)
                if not match:raise ValueError('Unexpected chunk name')
                files.append((int(match[1]),f))
            nextrow=1
            for start,f in sorted(files):
                raw=f.read_bytes();d=json.loads(raw)
                if start!=nextrow or d['start']!=start or d['book']!=b['id'] or d['sheet']!=s['id'] or d['end']>s['rows'] or d['end']<start:raise ValueError(f'Chunk mismatch: {f.name}')
                n=d['end']-start+1
                for key in ['values','display','formulas','notes']:
                    if len(d[key])!=n or any(len(r)!=s['cols'] for r in d[key]):raise ValueError(f'Invalid dimensions: {f.name}')
                h.update(f.name.encode());h.update(raw);seen.add(f.name)
                # Store original JSON in UTF-8-safe fragments under 400KB each for later D1 migration.
                text=raw.decode('utf-8'); parts=[];buf=[];size=0
                for ch in text:
                    z=len(ch.encode('utf-8'))
                    if size+z>400_000:parts.append(''.join(buf));buf=[];size=0
                    buf.append(ch);size+=z
                if buf:parts.append(''.join(buf))
                for i,part in enumerate(parts):chunks.append((b['id'],str(s['id']),start,d['end'],i,part,sha(part.encode())))
                nextrow=d['end']+1
            if nextrow!=s['rows']+1:raise ValueError(f'Row gap book {bi}, sheet {si}')
    if seen!={f.name for f in src.glob('b*-s*-r*.json')}:raise ValueError('Unexpected extra chunks')
    out.parent.mkdir(parents=True,exist_ok=True);c=sqlite3.connect(out)
    try:
        c.execute('PRAGMA foreign_keys=ON')
        for f in sorted((ROOT/'migrations').glob('*.sql')):c.executescript(f.read_text())
        sid=h.hexdigest();c.execute('insert into import_runs values(?,?,?,?,?)',(sid,'V23-export',sid,datetime.datetime.now(datetime.timezone.utc).isoformat(),'staged'))
        c.executemany('insert into legacy_chunks values(?,?,?,?,?,?,?,?)',((sid,*chunk) for chunk in chunks));c.commit()
        assert c.execute('PRAGMA integrity_check').fetchone()==('ok',)
        print(f'Staged {len(seen)} source chunks / {len(chunks)} fragments locally. Auth records excluded; transform and verify before remote import.')
    except BaseException:
        c.close();out.unlink(missing_ok=True);raise
    finally:c.close()
if __name__=='__main__':main()
