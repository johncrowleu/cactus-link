from pathlib import Path
from contextlib import closing
import json, sqlite3, tempfile, subprocess, sys
root=Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory() as t:
    d=Path(t);src=d/'export';src.mkdir()
    def put(name,x):(src/name).write_text(json.dumps(x,ensure_ascii=False))
    put('manifest.json',{'format':'cactus-v23-export-v1','books':[{'id':'test-core','sheets':[{'id':1,'name':'demo','rows':2,'cols':1}]}]})
    put('COMPLETE.json',{'format':'cactus-v23-export-v1','books':1})
    put('passwords.private.json',{'fake':'excluded'})
    put('b0-s0-r1.json',{'book':'test-core','sheet':1,'start':1,'end':2,'values':[['hello'],[{'$date':'2026-11-21T00:00:00Z'}]],'display':[['hello'],['21.11.2026']],'formulas':[[''],['']],'notes':[[''],['']]})
    out=d/'stage.sqlite'
    subprocess.run([sys.executable,str(root/'tools/stage_export.py'),str(src),str(out)],check=True)
    with closing(sqlite3.connect(out)) as c:
        assert c.execute('select count(*) from legacy_chunks').fetchone()==(1,)
        assert c.execute('select count(*) from password_records').fetchone()==(0,)
        assert c.execute('select state from import_runs').fetchone()==('staged',)
    (src/'b0-s0-r1.json').unlink()
    out2=d/'gap.sqlite'
    r=subprocess.run([sys.executable,str(root/'tools/stage_export.py'),str(src),str(out2)],capture_output=True)
    assert r.returncode!=0 and not out2.exists()
print('Staging: complete snapshot accepted; missing rows rejected; password hashes excluded')
