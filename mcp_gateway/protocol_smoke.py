"""Run in a disposable SDK environment: python mcp_gateway/protocol_smoke.py.
Tests real protocol plumbing with a mocked internal verifier, not live OAuth.
"""
import os
import time
import unittest
from unittest.mock import patch

from starlette.testclient import TestClient
from server import build

RESOURCE = 'https://mcp.example/mcp'
ENV = {
    'CLOCKBOOK_MCP_PHASE1_ENABLED': 'true',
    'CLOCKBOOK_MCP_RESOURCE': RESOURCE,
    'CLOCKBOOK_MCP_ISSUER': 'https://issuer.example/',
    'CLOCKBOOK_MCP_VERIFY_URL': 'https://identity.example/internal/mcp/verify',
    'CLOCKBOOK_MCP_GATEWAY_SECRET': 's'*48,
    'CLOCKBOOK_MCP_OAUTH_CLIENT': 'claude-test-client',
}


class ProtocolTest(unittest.TestCase):
    def test_empty_surface_and_revocation(self):
        state = {'allow': True}
        async def remote(endpoint, secret, token):
            return int(time.time())+300 if state['allow'] and token == 'valid-token' else None
        with patch.dict(os.environ, ENV), patch('server.verify_remote', remote):
            with TestClient(build(), base_url='https://mcp.example') as client:
                headers = {'Accept':'application/json, text/event-stream', 'Authorization':'Bearer valid-token',
                           'MCP-Protocol-Version':'2025-11-25'}
                def call(method, params=None, auth=True):
                    h = headers if auth else {k:v for k,v in headers.items() if k!='Authorization'}
                    return client.post('/mcp', headers=h, json={'jsonrpc':'2.0','id':1,'method':method,'params':params or {}})
                meta = client.get('/.well-known/oauth-protected-resource/mcp')
                self.assertEqual(meta.status_code,200)
                self.assertEqual(meta.json()['resource'],RESOURCE)
                unauth = call('initialize',auth=False)
                self.assertEqual(unauth.status_code,401)
                self.assertIn('resource_metadata',unauth.headers.get('www-authenticate',''))
                init = call('initialize', {'protocolVersion':'2025-11-25','capabilities':{},'clientInfo':{'name':'smoke','version':'1'}})
                self.assertEqual(init.status_code,200)
                self.assertIn('result',init.json())
                for method, field in [('tools/list','tools'),('resources/list','resources'),('resources/templates/list','resourceTemplates'),('prompts/list','prompts')]:
                    result = call(method).json()
                    self.assertEqual(result['result'][field],[])
                result=call('tools/call',{'name':'create_task','arguments':{}}).json()
                self.assertTrue('error' in result or result.get('result',{}).get('isError'))
                state['allow']=False
                self.assertEqual(call('tools/list').status_code,401)


if __name__=='__main__':
    unittest.main()
