"""Authenticated loopback gateway. Publish only through a HTTPS tunnel protected by a bearer token."""
import os, json, hmac, http.client, socket, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TOKEN=os.environ.get('AI_GATEWAY_TOKEN','')
MODELS=set(s.strip() for s in os.environ.get('AI_ALLOWED_MODELS','qwen3.5:4b').split(',') if s.strip())
SLOTS=threading.BoundedSemaphore(1)
OLLAMA_CONNECTION=http.client.HTTPConnection
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,status,msg):
        raw=json.dumps({'error':msg}).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
    def authorized(self):
        return bool(TOKEN) and hmac.compare_digest(self.headers.get('Authorization','').encode(),('Bearer '+TOKEN).encode())
    def do_GET(self):
        if not self.authorized():return self.reply(401,'Unauthorized')
        if self.path!='/health':return self.reply(404,'Not found')
        conn=OLLAMA_CONNECTION('127.0.0.1',11434,timeout=4)
        try:
            conn.request('GET','/api/tags');res=conn.getresponse();data=json.loads(res.read(500001));models=sorted(MODELS & {x.get('name') for x in data.get('models',[])}) if res.status==200 else []
            raw=json.dumps({'ok':bool(models),'models':models}).encode();self.send_response(200 if models else 503);self.send_header('Content-Type','application/json');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
        except (OSError,ValueError,TypeError,AttributeError,http.client.HTTPException):
            self.reply(503,'Ollama unavailable')
        finally:conn.close()
    def do_POST(self):
        if not self.authorized():return self.reply(401,'Unauthorized')
        if self.path!='/api/chat':return self.reply(404,'Not found')
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=350000: return self.reply(413,'Invalid request size')
            data=json.loads(self.rfile.read(n));messages=data.get('messages');model=data.get('model')
            if model not in MODELS or not isinstance(messages,list) or not 1<=len(messages)<=40:raise ValueError()
            if any(not isinstance(m,dict) or m.get('role') not in ('user','assistant','system') or not isinstance(m.get('content'),str) for m in messages):raise ValueError()
            if sum(len(m['content']) for m in messages)>65000:raise ValueError()
            options=data.get('options',{});limit=options.get('num_predict',2048)
            if limit not in (2048,4096):raise ValueError()
            payload={'model':model,'messages':[{'role':m['role'],'content':m['content']} for m in messages],'stream':False,'think':data.get('think') is True,'options':{'num_ctx':12288,'num_predict':limit,'temperature':0.35},'keep_alive':'15m'}
        except (ValueError,TypeError,AttributeError):return self.reply(400,'Invalid request')
        if not SLOTS.acquire(blocking=False):return self.reply(429,'Local model busy')
        conn=OLLAMA_CONNECTION('127.0.0.1',11434,timeout=95)
        sent=False
        try:
            conn.request('POST','/api/chat',json.dumps(payload,ensure_ascii=False).encode(),{'Content-Type':'application/json'});response=conn.getresponse()
            if response.status!=200:
                print('Ollama HTTP status:',response.status,flush=True);return self.reply(502,'Local model unavailable')
            raw=response.read(500001)
            if len(raw)>500000:raise ValueError('Response too large')
            value=json.loads(raw)
            if not isinstance(value.get('message',{}).get('content'),str):raise ValueError('Bad response')
            raw=json.dumps({'message':{'content':value['message']['content']},'done_reason':value.get('done_reason')},ensure_ascii=False).encode()
            self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.send_header('Cache-Control','no-store');self.end_headers();sent=True;self.wfile.write(raw)
        except (OSError,ValueError,TypeError,AttributeError,http.client.HTTPException) as exc:
            print('Ollama gateway error:',type(exc).__name__,flush=True)
            if not sent:
                try:self.reply(502,'Local model unavailable')
                except OSError:pass
        finally:conn.close();SLOTS.release()
class Server(ThreadingHTTPServer):
    def get_request(self):
        sock,addr=super().get_request();sock.settimeout(30);return sock,addr
if __name__=='__main__':
    if len(TOKEN)<32:raise SystemExit('Set AI_GATEWAY_TOKEN to a random secret of at least 32 characters.')
    print('CACTUS AI gateway: http://127.0.0.1:8768 (loopback only)');Server(('127.0.0.1',8768),Handler).serve_forever()
