"""Actual SDK protocol checks, using mocked verification and operational transport."""
import os
import time
import unittest
from unittest.mock import patch
from starlette.testclient import TestClient
from server import build
from protocol_smoke import ENV
from mcp_phase2_contracts import CONTRACTS, ClientsPage


class ReadProtocolTest(unittest.TestCase):
    def test_read_surface(self):
        state={'allow':True}; forwarded=[]
        async def verify(endpoint,secret,token):
            return int(time.time())+300 if state['allow'] and token=='valid-token' else None
        async def read(endpoint,secret,token,name,args):
            forwarded.append((endpoint,token,name,args))
            return ClientsPage(items=[{'client_id':'c1','name':'Client A','code':'A'}])
        with patch.dict(os.environ,{**ENV,'CLOCKBOOK_MCP_PHASE2_ENABLED':'true'}), patch('server.verify_remote',verify), patch('read_tools.remote_read',read):
            with TestClient(build(),base_url='https://mcp.example') as client:
                headers={'Accept':'application/json, text/event-stream','Authorization':'Bearer valid-token','MCP-Protocol-Version':'2025-11-25'}
                def call(method,params=None):
                    return client.post('/mcp',headers=headers,json={'jsonrpc':'2.0','id':1,'method':method,'params':params or {}})
                self.assertIn('result',call('initialize',{'protocolVersion':'2025-11-25','capabilities':{},'clientInfo':{'name':'smoke','version':'1'}}).json())
                tools=call('tools/list').json()['result']['tools']
                self.assertEqual({t['name'] for t in tools},set(CONTRACTS));self.assertEqual(len(tools),7)
                for t in tools:
                    self.assertFalse(t['inputSchema']['additionalProperties']);self.assertFalse(t['outputSchema']['additionalProperties']);self.assertTrue(t['annotations']['readOnlyHint'])
                for method,field in [('resources/list','resources'),('resources/templates/list','resourceTemplates'),('prompts/list','prompts')]:
                    self.assertEqual(call(method).json()['result'][field],[])
                result=call('tools/call',{'name':'search_clients','arguments':{'query':'A'}}).json()['result']
                self.assertFalse(result.get('isError',False));self.assertEqual(result['structuredContent']['items'][0]['client_id'],'c1')
                self.assertEqual(forwarded,[('https://identity.example/internal/mcp/read','valid-token','search_clients',{'query':'A','limit':25,'offset':0})])
                for name,args in [('create_task',{}),('search_clients',{'employee_id':'other'}),('search_clients',{'limit':True})]:
                    result=call('tools/call',{'name':name,'arguments':args}).json()
                    self.assertTrue('error' in result or result.get('result',{}).get('isError'))
                self.assertEqual(len(forwarded),1)
                state['allow']=False
                self.assertEqual(call('tools/list').status_code,401)

if __name__=='__main__':unittest.main()
