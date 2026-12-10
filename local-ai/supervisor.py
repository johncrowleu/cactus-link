"""One-click local AI host. Owns the loopback gateway and one Quick Tunnel.
The existing Worker secrets are changed only after authenticated remote verification.
No employee prompts are written to logs. No new cloud resources are provisioned.
"""
import argparse
import datetime
import json
import os
import pathlib
import queue
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
HOME = pathlib.Path(os.environ.get('LOCALAPPDATA', str(pathlib.Path.home()))) / 'CACTUS_LINK_AI_GATEWAY'
MODEL = 'qwen3.5:4b'
URL_PATTERN = re.compile(r'https://[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com\b', re.I)
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

def request(url, token=None, data=None, timeout=5):
    headers = {'Accept': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if data is not None:
        headers['Content-Type'] = 'application/json'
        data = json.dumps(data).encode('utf-8')
    with HTTP.open(urllib.request.Request(url, data=data, headers=headers), timeout=timeout) as response:
        raw = response.read(500001)
        if len(raw) > 500000:
            raise ValueError('oversized response')
        return json.loads(raw)

def executable(name, locations=()):
    p = shutil.which(name)
    if p:
        return p
    for p in locations:
        if pathlib.Path(p).is_file():
            return str(p)
    return None

def atomic_json(path, value):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')
    os.replace(tmp, path)

def tunnel_url(line):
    # Only the actual generated Quick Tunnel hostname, not informational links.
    if '|' not in line:
        return None
    m = URL_PATTERN.search(line)
    return m.group(0).lower() if m else None

def terminate(proc):
    if proc is None or proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5)

class InstanceLock:
    def __init__(self, path):
        self.path = path
        self.f = None
    def __enter__(self):
        self.f = open(self.path, 'a+b')
        self.f.seek(0, 2)
        if self.f.tell() == 0:
            self.f.write(b'0'); self.f.flush()
        self.f.seek(0)
        try:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(self.f.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.f.close(); self.f = None
            raise RuntimeError('CACTUS AI already running')
        return self
    def __exit__(self, *args):
        if self.f:
            self.f.close()

class Host:
    def __init__(self, root=ROOT, home=HOME):
        self.root, self.home = pathlib.Path(root), pathlib.Path(home)
        self.home.mkdir(parents=True, exist_ok=True)
        self.stop_file = self.home / 'stop.request'
        self.status_file = self.home / 'status.json'
        self.log_file = self.home / 'host.log'
        self.gateway = self.tunnel = self.ollama = None
        self.url = self.registered = None
        self.model = MODEL
        self.token = None
        self.last_state = None
        self.remote_failures = 0
        self.generation_verified = False
        self.status('starting', 'Запуск CACTUS AI')
    def status(self, code, message):
        state = (code, message)
        atomic_json(self.status_file, {'state': code, 'message': message, 'model': self.model, 'updated': time.time(), 'generation_verified': self.generation_verified})
        if state != self.last_state:
            if self.log_file.exists() and self.log_file.stat().st_size > 512000:
                self.log_file.replace(self.home / 'host.previous.log')
            with self.log_file.open('a', encoding='utf-8') as f:
                f.write(datetime.datetime.now().isoformat(timespec='seconds') + ' ' + message + '\n')
            self.last_state = state
    def stopped(self):
        return self.stop_file.exists()
    def sleep(self, seconds):
        for _ in range(int(seconds * 2)):
            if self.stopped():
                break
            time.sleep(.5)
    def configure(self):
        key = self.home / 'gateway-token.txt'
        if not key.exists():
            key.write_text(secrets.token_urlsafe(32), encoding='utf-8')
        self.token = key.read_text(encoding='utf-8-sig').strip()
        if len(self.token) < 32 or any(c.isspace() for c in self.token):
            raise RuntimeError('Неверный локальный ключ. Восстанови gateway-token.txt.')
        # Prefer the original, downloaded Qwen. Never invoke a cloud model through Ollama.
        model_path = self.home / 'model.txt'
        model_path.write_text(MODEL, encoding='utf-8')
        self.model = MODEL
        self.node = executable('node')
        self.wrangler = self.root / 'node_modules/wrangler/bin/wrangler.js'
        if not self.node or not self.wrangler.is_file() or not (self.root / 'wrangler.manual.jsonc').is_file() or not (self.root / 'private-data/cloudflare-only.json').is_file():
            raise RuntimeError('Сначала обнови подключённую установку LINK через 00_UPDATE_AND_RUN.bat.')
        pf = pathlib.Path(os.environ.get('ProgramFiles', 'C:/Program Files'))
        pfx86 = pathlib.Path(os.environ.get('ProgramFiles(x86)', 'C:/Program Files (x86)'))
        self.cloudflared = executable('cloudflared', [pf/'cloudflared/cloudflared.exe', pfx86/'cloudflared/cloudflared.exe', pf/'cloudflare/cloudflared.exe'])
        if not self.cloudflared:
            raise RuntimeError('Не найден cloudflared. Установи официальный Cloudflare.cloudflared через winget.')
        self.ollama_exe = executable('ollama', [self.home.parent/'Programs/Ollama/ollama.exe'])
        if not self.ollama_exe:
            raise RuntimeError('Не найден Ollama. Установи Ollama для Windows.')
    def ensure_ollama(self):
        try:
            tags = request('http://127.0.0.1:11434/api/tags')
        except (OSError, ValueError):
            self.status('starting', 'Запускаю Ollama')
            if self.ollama is None or self.ollama.poll() is not None:
                env = dict(os.environ, OLLAMA_HOST='127.0.0.1:11434', OLLAMA_NO_CLOUD='1')
                self.ollama = subprocess.Popen([self.ollama_exe, 'serve'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
            return False
        if self.model not in {m.get('name') for m in tags.get('models', [])}:
            self.status('error', 'Модель qwen3.5:4b не скачана. Выполни ollama pull qwen3.5:4b один раз.')
            return False
        return True
    def start_gateway(self):
        if self.gateway is None or self.gateway.poll() is not None:
            env = dict(os.environ, AI_GATEWAY_TOKEN=self.token, AI_ALLOWED_MODELS=self.model)
            with (self.home/'gateway.log').open('w', encoding='utf-8') as log:
                self.gateway = subprocess.Popen([sys.executable, '-u', str(self.root/'local-ai/gateway.py')], env=env, stdout=log, stderr=log, creationflags=NO_WINDOW)
            self.generation_verified = False
    def health(self, origin):
        value = request(origin + '/health', self.token, timeout=8)
        return value.get('ok') is True and self.model in value.get('models', [])
    def ensure_gateway(self):
        self.start_gateway()
        try:
            return self.health('http://127.0.0.1:8768')
        except (OSError, ValueError):
            if self.gateway.poll() is not None:
                self.status('error', 'Шлюз не запустился. Если открыто старое окно №20, закрой его один раз. Подробности в gateway.log.')
            else:
                self.status('starting', 'Проверяю локальный шлюз')
            return False
    def verify_generation(self):
        self.status('starting', 'Проверяю генерацию Qwen (первый запуск может быть медленным)')
        try:
            r = request('http://127.0.0.1:8768/api/chat', self.token, {'model': self.model,'messages':[{'role':'user','content':'Reply with OK only.'}],'think':False,'options':{'num_predict':2048}}, timeout=105)
            self.generation_verified = bool(r.get('message', {}).get('content', '').strip())
        except (OSError, ValueError, AttributeError):
            self.generation_verified = False
        if not self.generation_verified:
            self.status('error', 'Qwen не вернула тестовый ответ. Повторю проверку; GPT остаётся резервом.')
        return self.generation_verified
    def start_tunnel(self):
        terminate(self.tunnel)
        self.url = None
        self.remote_failures = 0
        self.status('starting', 'Создаю защищённый туннель Cloudflare')
        self.tunnel_started = time.monotonic()
        self.lines = queue.Queue(maxsize=100)
        self.tunnel = subprocess.Popen([self.cloudflared, 'tunnel', '--url', 'http://127.0.0.1:8768'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace', creationflags=NO_WINDOW)
        proc, lines = self.tunnel, self.lines
        def read():
            for line in proc.stdout:
                url = tunnel_url(line)
                if url:
                    try: lines.put_nowait(url)
                    except queue.Full: pass
        threading.Thread(target=read, daemon=True).start()
    def ensure_tunnel(self):
        if self.tunnel is None or self.tunnel.poll() is not None:
            self.start_tunnel()
        if self.url is None:
            try:
                self.url = self.lines.get(timeout=2)
            except queue.Empty:
                if time.monotonic() - self.tunnel_started > 60:
                    terminate(self.tunnel); self.tunnel = None
                return False
        try:
            if not self.health(self.url):
                raise ValueError('health unavailable')
        except (OSError, ValueError):
            self.remote_failures += 1
            self.status('starting', 'Туннель пока недоступен. Восстанавливаю соединение.')
            if self.remote_failures >= 4:
                terminate(self.tunnel); self.tunnel = None
            return False
        self.remote_failures = 0
        return True
    def register(self):
        if self.registered == self.url:
            return True
        if not URL_PATTERN.fullmatch(self.url or ''):
            raise RuntimeError('Invalid tunnel address')
        self.status('starting', 'Привязываю проверенный туннель к существующему LINK')
        payload = json.dumps({'AI_LOCAL_URL':self.url,'AI_LOCAL_TOKEN':self.token,'AI_LOCAL_MODEL':self.model})
        # Secrets go via stdin, not command line, status, or log. Do not retry endlessly on a bad login.
        try:
            r = subprocess.run([self.node, str(self.wrangler),'secret','bulk','--config','wrangler.manual.jsonc'], cwd=self.root, input=payload, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120, creationflags=NO_WINDOW)
            if r.returncode != 0:
                self.status('error','Не удалось обновить секреты Worker. Проверь авторизацию Cloudflare и подключение LINK; повторю через минуту.')
                return False
        except (OSError, subprocess.TimeoutExpired):
            self.status('error','Cloudflare не ответил при привязке. Повторю через минуту.')
            return False
        self.registered = self.url
        return True
    def run(self):
        try:
            self.configure()
            while not self.stopped():
                if not self.ensure_ollama():
                    self.generation_verified = False; self.sleep(10); continue
                if not self.ensure_gateway():
                    self.sleep(5); continue
                if not self.generation_verified and not self.verify_generation():
                    self.sleep(20); continue
                if not self.ensure_tunnel():
                    self.sleep(5); continue
                if not self.register():
                    self.sleep(60); continue
                self.status('online','Qwen в сети. LINK подключён; GPT — резерв.')
                self.sleep(20)
        except Exception as e:
            self.status('error', str(e) if isinstance(e, RuntimeError) else 'Ошибка запуска: '+type(e).__name__+'. Проверь журнал.')
            return 1
        finally:
            terminate(self.tunnel); terminate(self.gateway); terminate(self.ollama)
            if self.stopped(): self.status('stopped','Qwen остановлена. LINK использует разрешённый резерв GPT.')
        return 0

def main():
    parser=argparse.ArgumentParser(); parser.add_argument('--stop',action='store_true'); a=parser.parse_args()
    HOME.mkdir(parents=True, exist_ok=True)
    if a.stop:
        (HOME/'stop.request').touch(); return 0
    try:
        with InstanceLock(HOME/'host.lock'):
            (HOME/'stop.request').unlink(missing_ok=True)
            return Host().run()
    except RuntimeError as e:
        print(str(e)); return 2
if __name__=='__main__':
    sys.exit(main())
