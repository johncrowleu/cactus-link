import json
import pathlib
import tempfile
import threading
import unittest
from unittest.mock import patch, Mock
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import supervisor as s
import gateway as g

class ModelHandler(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def reply(self,obj):
        data=json.dumps(obj).encode();self.send_response(200);self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
    def do_GET(self): self.reply({'models':[{'name':s.MODEL}]})
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert body['model']==s.MODEL
        self.reply({'message':{'content':'OK'},'done_reason':'stop'})

class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.home=pathlib.Path(self.tmp.name)
        self.host=s.Host(self.home,self.home);self.host.token='x'*40
    def test_tunnel_extraction_strict(self):
        self.assertEqual(s.tunnel_url('INF | https://abc-xyz.trycloudflare.com |'),'https://abc-xyz.trycloudflare.com')
        self.assertIsNone(s.tunnel_url('https://docs.trycloudflare.com'))
        self.assertIsNone(s.tunnel_url('INF | https://evil.example |'))
        self.assertFalse(s.URL_PATTERN.fullmatch('https://abc.trycloudflare.com.evil.example'))
    def test_single_instance(self):
        with s.InstanceLock(self.home/'lock'):
            with self.assertRaises(RuntimeError):
                with s.InstanceLock(self.home/'lock'):pass
        with s.InstanceLock(self.home/'lock'):pass
    def test_register_once_and_on_changed_url(self):
        h=self.host;h.node='node';h.wrangler=self.home/'wrangler.js';h.url='https://first.trycloudflare.com'
        with patch.object(s.subprocess,'run',return_value=Mock(returncode=0)) as run:
            self.assertTrue(h.register());self.assertTrue(h.register());self.assertEqual(run.call_count,1)
            self.assertEqual(json.loads(run.call_args.kwargs['input'])['AI_LOCAL_TOKEN'],h.token)
            self.assertNotIn(h.token,str(run.call_args.args))
            h.url='https://second.trycloudflare.com';self.assertTrue(h.register());self.assertEqual(run.call_count,2)
        self.assertNotIn(h.token,h.log_file.read_text())
    def test_failed_registration_retries(self):
        h=self.host;h.node='node';h.wrangler='wrangler';h.url='https://first.trycloudflare.com'
        with patch.object(s.subprocess,'run',side_effect=[Mock(returncode=1),Mock(returncode=0)]) as run:
            self.assertFalse(h.register());self.assertIsNone(h.registered);self.assertTrue(h.register());self.assertEqual(run.call_count,2)
    def test_health_and_generation_over_real_http(self):
        model=ThreadingHTTPServer(('127.0.0.1',0),ModelHandler);threading.Thread(target=model.serve_forever,daemon=True).start()
        self.addCleanup(model.server_close);self.addCleanup(model.shutdown)
        server=g.Server(('127.0.0.1',0),g.Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
        self.addCleanup(server.server_close);self.addCleanup(server.shutdown)
        real=g.http.client.HTTPConnection
        def connect(host,port=None,**kw):return real(host,model.server_port if port==11434 else port,**kw)
        url=f'http://127.0.0.1:{server.server_port}'
        with patch.object(g,'TOKEN',self.host.token),patch.object(g,'MODELS',{s.MODEL}),patch.object(g,'OLLAMA_CONNECTION',side_effect=connect):
            with self.assertRaises(s.urllib.error.HTTPError) as err:s.request(url+'/health')
            self.assertEqual(err.exception.code,401)
            self.assertTrue(self.host.health(url))
            self.assertEqual(s.request(url+'/api/chat',self.host.token,{'model':s.MODEL,'messages':[{'role':'user','content':'Hi'}]})['message']['content'],'OK')
            with self.assertRaises(s.urllib.error.HTTPError) as err:s.request(url+'/api/chat',self.host.token,{'model':'other','messages':[{'role':'user','content':'Hi'}]})
            self.assertEqual(err.exception.code,400)
    def test_restart_tunnel_after_four_failures(self):
        h=self.host;h.url='https://first.trycloudflare.com';h.tunnel=Mock();h.tunnel.poll.return_value=None
        with patch.object(h,'health',return_value=False),patch.object(s,'terminate') as term:
            for i in range(4):self.assertFalse(h.ensure_tunnel())
            term.assert_called_once();self.assertIsNone(h.tunnel)
    def test_no_registration_before_readiness(self):
        h=self.host;events=[]
        h.configure=lambda:None
        h.ensure_ollama=lambda:events.append('ollama') or True
        h.ensure_gateway=lambda:events.append('gateway') or True
        h.verify_generation=lambda:events.append('generation') or True
        h.ensure_tunnel=lambda:events.append('tunnel') or True
        h.register=lambda:events.append('register') or True
        h.sleep=lambda _:(h.stop_file.touch())
        self.assertEqual(h.run(),0)
        self.assertEqual(events,['ollama','gateway','generation','tunnel','register'])
if __name__=='__main__':unittest.main()
