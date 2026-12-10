import json, tempfile, pathlib, unittest
from unittest.mock import patch, Mock
from pull_agent import PullHost, worker_origin, MODEL

class PullTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=pathlib.Path(self.tmp.name)
        self.host=PullHost(self.root,self.root);self.host.origin='https://cactus-link-v24-manual-test.x.workers.dev';self.host.token='x'*43
    def test_exact_origin(self):
        self.assertEqual(worker_origin(self.host.origin),self.host.origin)
        for origin in ['http://cactus-link-v24-manual-test.x.workers.dev','https://cactus-link-v24-manual-test.x.workers.dev.evil.test','https://evil.test','https://cactus-link-v24-manual-test.x.workers.dev/other']:
            with self.assertRaises(RuntimeError):worker_origin(origin)
    def test_real_model_call_not_gateway(self):
        with patch('pull_agent.request',return_value={'message':{'content':'OK'},'done_reason':'stop'}) as call:
            self.assertTrue(self.host.warm());self.assertTrue(self.host.generation_verified)
            self.assertEqual(call.call_args.args[0],'http://127.0.0.1:11434/api/chat')
            self.assertEqual(call.call_args.kwargs['data']['model'],MODEL)
            self.assertEqual(call.call_args.kwargs['data']['options']['num_predict'],32)
    def test_warm_failure_does_not_claim_ready(self):
        with patch('pull_agent.request',return_value={'message':{'content':''}}):
            self.assertFalse(self.host.warm());self.assertFalse(self.host.generation_verified)
    def test_only_allowed_model_and_roles(self):
        with patch('pull_agent.request') as call:
            for payload in [{'model':'other','messages':[]},{'model':MODEL,'messages':[{'role':'tool','content':'test'}]}]:
                with self.assertRaises(ValueError):self.host.inference(payload,5)
            call.assert_not_called()
    def test_job_result_is_sent_to_claimed_worker_without_logging_prompt(self):
        job={'id':'a'*36,'claim':'b'*36,'payload':{'model':MODEL,'messages':[{'role':'user','content':'TOP SECRET TEST'}]},'remaining_ms':50000}
        with patch.object(self.host,'inference',return_value={'content':'OK','done_reason':'stop'}),patch.object(self.host,'call',return_value={'ok':True}) as call:
            self.host.execute(job);self.assertEqual(call.call_args.args,('complete',{'id':'a'*36,'claim':'b'*36,'content':'OK','done_reason':'stop'}))
        self.assertNotIn('TOP SECRET TEST',self.host.log_file.read_text())
    def test_error_reports_failed_job(self):
        job={'id':'a'*36,'claim':'b'*36,'payload':{},'remaining_ms':50000}
        with patch.object(self.host,'inference',side_effect=TimeoutError),patch.object(self.host,'call',return_value={'ok':True}) as call:
            self.host.execute(job);self.assertEqual(call.call_args.args,('complete',{'id':'a'*36,'claim':'b'*36}));self.assertFalse(self.host.generation_verified)
if __name__=='__main__':unittest.main()
