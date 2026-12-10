"""Outbound-only CACTUS LINK inference host. No public local port or tunnel."""
import json, os, re, secrets, subprocess, sys, threading, time, uuid, urllib.request
from urllib.parse import urlsplit
from urllib.error import HTTPError
from supervisor import Host, ROOT, HOME, MODEL, NO_WINDOW, InstanceLock, executable, request, terminate, NoRedirect


# For the fixed, verified Worker hostname, honour the Windows/system HTTPS proxy.
# Ollama always stays loopback-only, using supervisor.request without proxies.
REMOTE = urllib.request.build_opener(urllib.request.ProxyHandler(), NoRedirect())
def remote_request(url, token, data, timeout):
    headers={'Accept':'application/json','Authorization':'Bearer '+token,'Content-Type':'application/json'}
    with REMOTE.open(urllib.request.Request(url,data=json.dumps(data).encode('utf-8'),headers=headers),timeout=timeout) as response:
        raw=response.read(500001)
        if len(raw)>500000:raise ValueError('oversized response')
        return json.loads(raw)


def worker_origin(value):
    p = urlsplit(value)
    if (p.scheme != 'https' or not re.fullmatch(r'cactus-link-v24-manual-test\.[a-z0-9-]+\.workers\.dev', p.netloc, re.I)
            or p.path not in ('', '/') or p.query or p.fragment):
        raise RuntimeError('Не найден безопасный адрес существующего LINK в private-data/cloudflare-only.json.')
    return 'https://' + p.netloc


class PullHost(Host):
    def configure(self):
        marker = json.loads((self.root/'private-data/cloudflare-only.json').read_text(encoding='utf-8-sig'))
        if marker.get('contract') != 'cactus-cloudflare-only-v1' or marker.get('name') != 'cactus-link-v24-manual-test':
            raise RuntimeError('Неверная конфигурация LINK.')
        self.origin = worker_origin(marker['cloudOrigin'])
        key = self.home/'gateway-token.txt'
        if not key.exists():
            key.write_text(secrets.token_urlsafe(32), encoding='utf-8')
        self.token = key.read_text(encoding='utf-8-sig').strip()
        if not 32 <= len(self.token) <= 480 or any(c.isspace() for c in self.token):
            raise RuntimeError('Повреждён существующий ключ CACTUS AI.')
        self.ollama_exe = executable('ollama', [self.home.parent/'Programs/Ollama/ollama.exe'])
        if not self.ollama_exe:
            raise RuntimeError('Ollama не найден.')
        self.model = MODEL
        self.last_register = -1000
        self.instance = str(uuid.uuid4())
        self.pending_result = None

    def call(self, endpoint, data, timeout=15):
        return remote_request(self.origin+'/api/ai/host/'+endpoint, self.token, data, timeout)

    def state(self, endpoint='heartbeat', ready=None):
        return self.call(endpoint, {'model':self.model,'ready':self.generation_verified if ready is None else ready,'instance':self.instance})

    def register_pull(self):
        now = time.monotonic()
        if now-self.last_register < 120:
            return False
        self.last_register = now
        node = executable('node')
        wrangler = self.root/'node_modules/wrangler/bin/wrangler.js'
        if not node or not wrangler.is_file() or not (self.root/'wrangler.manual.jsonc').is_file():
            self.status('error','Не найдена конфигурация Wrangler. Сначала обнови LINK.')
            return False
        self.status('starting','Привязываю существующий ключ к обратному подключению LINK.')
        # Never pass the key as a command argument or print Wrangler output.
        try:
            r = subprocess.run([node,str(wrangler),'secret','bulk','--config','wrangler.manual.jsonc'],cwd=self.root,
                input=json.dumps({'AI_LOCAL_TOKEN':self.token,'AI_LOCAL_TRANSPORT':'pull','AI_LOCAL_MODEL':MODEL}),
                text=True,encoding='utf-8',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=100,
                creationflags=NO_WINDOW,env=dict(os.environ,WRANGLER_SEND_METRICS='false'))
            if r.returncode==0:return True
        except (OSError,subprocess.TimeoutExpired):pass
        self.status('error','Не удалось подтвердить ключ через Wrangler. Проверь авторизацию Cloudflare.')
        return False

    def inference(self,payload,timeout):
        messages=payload.get('messages')
        if payload.get('model')!=MODEL or not isinstance(messages,list) or not 1<=len(messages)<=40:
            raise ValueError('bad payload')
        if any(not isinstance(m,dict) or m.get('role') not in ('user','assistant','system') or not isinstance(m.get('content'),str) for m in messages):
            raise ValueError('bad messages')
        if sum(len(m['content']) for m in messages)>65000:raise ValueError('context too large')
        n=payload.get('options',{}).get('num_predict',2048)
        if n not in (32,2048,4096):raise ValueError('bad limit')
        data={'model':MODEL,'messages':[{'role':m['role'],'content':m['content']} for m in messages],
              'stream':False,'think':payload.get('think') is True,
              'options':{'num_ctx':12288,'num_predict':n,'temperature':0.35},'keep_alive':'30m'}
        r=request('http://127.0.0.1:11434/api/chat',data=data,timeout=timeout)
        content=r.get('message',{}).get('content')
        if not isinstance(content,str) or not content.strip() or len(content)>24000:raise ValueError('empty or invalid response')
        return {'content':content,'done_reason':'length' if r.get('done_reason')=='length' else 'stop'}

    def warm(self):
        self.status('starting','Проверяю настоящую генерацию Qwen (не только доступность Ollama).')
        try:
            self.inference({'model':MODEL,'messages':[{'role':'user','content':'Reply OK only.'}], 'think':False,'options':{'num_predict':32}},145)
            self.generation_verified=True
            return True
        except Exception as e:
            self.generation_verified=False
            self.status('error','Пробная генерация Qwen: '+self.error_kind(e))
            return False

    @staticmethod
    def error_kind(e):
        return 'HTTP '+str(e.code) if isinstance(e,HTTPError) else type(e).__name__

    def execute(self,job):
        job_id=job.get('id');claim=job.get('claim')
        if not all(isinstance(v,str) and re.fullmatch(r'[a-f0-9-]{36}',v,re.I) for v in (job_id,claim)):
            raise ValueError('invalid job id')
        previous=getattr(self,'pending_result',None)
        if previous and previous.get('id')==job_id and previous.get('claim')==claim:
            self.deliver(previous);return
        remaining=job.get('remaining_ms',150000)
        if not isinstance(remaining,(int,float)):raise ValueError('invalid expiry')
        timeout=max(1,min(145,remaining/1000-5))
        done=threading.Event()
        def heartbeat():
            while not done.wait(10):
                try:self.state()
                except Exception:pass
        thread=threading.Thread(target=heartbeat,daemon=True);thread.start()
        result={'id':job_id,'claim':claim}
        try:
            self.status('online','Qwen выполняет запрос сотрудника.')
            result.update(self.inference(job['payload'],timeout))
        except Exception as e:
            self.generation_verified=False
            self.status('error','Ошибка генерации Qwen: '+self.error_kind(e))
        finally:done.set();thread.join(timeout=16)
        self.pending_result=result
        self.deliver(result)

    def deliver(self,result):
        # An expired claim cannot deliver an answer to a later chat.
        for attempt in range(3):
            try:
                self.call('complete',result,timeout=10)
                self.pending_result=None
                if 'content' in result:self.status('online','Qwen ответила через обратное подключение LINK.')
                return
            except HTTPError as e:
                if e.code in (401,409,422):
                    self.pending_result=None
                    self.status('error','Передача ответа: HTTP '+str(e.code));return
            except (OSError,ValueError):pass
            self.sleep(2)
        self.status('error','Не удалось доставить ответ в LINK. Повторно подключаюсь.')

    def run(self):
        try:
            self.configure()
            last_tags=0
            while not self.stopped():
                try:
                    if not self.generation_verified or time.monotonic()-last_tags>30:
                        if not self.ensure_ollama():
                            self.generation_verified=False;self.state(ready=False);self.sleep(10);continue
                        last_tags=time.monotonic()
                    if not self.generation_verified:
                        # Confirm credentials before making an expensive local warm-up.
                        self.state(ready=False)
                        if not self.warm():self.sleep(20);continue
                    reply=self.state('poll')
                    self.status('online','Qwen в сети: прямое исходящее HTTPS-подключение к LINK, без туннеля.')
                    if reply.get('job') is not None:self.execute(reply['job'])
                    else:
                        self.pending_result=None
                        self.sleep(5)
                except HTTPError as e:
                    if e.code==401:self.register_pull();self.sleep(10)
                    elif e.code==404:self.status('error','Сайт LINK ещё не обновлён до версии с обратным подключением.');self.sleep(20)
                    else:self.status('error','LINK: HTTP '+str(e.code)+'. Переподключаюсь.');self.sleep(10)
                except (OSError,ValueError,TypeError,KeyError) as e:
                    self.status('error','Соединение с LINK: '+self.error_kind(e)+'. Повторю автоматически.');self.sleep(10)
        except Exception as e:
            self.status('error',str(e) if isinstance(e,RuntimeError) else 'Запуск: '+self.error_kind(e));return 1
        finally:
            try:
                if hasattr(self,'origin'):self.state(ready=False)
            except Exception:pass
            terminate(self.ollama)
            if self.stopped():self.status('stopped','Qwen остановлена; GPT — разрешённый резерв.')
        return 0


def main():
    HOME.mkdir(parents=True,exist_ok=True)
    try:
        with InstanceLock(HOME/'host.lock'):
            (HOME/'stop.request').unlink(missing_ok=True)
            return PullHost().run()
    except RuntimeError as e:
        print(str(e));return 2

if __name__=='__main__':sys.exit(main())
