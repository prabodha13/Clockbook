"""Actual SDK protocol checks, using mocked verification and operational transport."""
import os
import time
import unittest
from unittest.mock import patch
from starlette.testclient import TestClient
from server import build
from protocol_smoke import ENV
from mcp_phase2_contracts import CONTRACTS, ClientsPage, ContextResult, TASK_CLASSIFICATION_GUIDANCE


class ReadProtocolTest(unittest.TestCase):
    def test_read_surface(self):
        state={'allow':True}; forwarded=[]
        async def verify(endpoint,secret,token):
            return int(time.time())+300 if state['allow'] and token=='valid-token' else None
        async def read(endpoint,secret,token,name,args):
            forwarded.append((endpoint,token,name,args))
            if name=='get_task_creation_context':
                return ContextResult(client_id='c1',kind='ordinary',template_policy='mandatory',mapped_work_type='Bookkeeping',template_ids=['tpl1','tpl2'],available_work_roles=[],available_task_types=[],catalogue_partial=False,status='blocked',note='Select the required template.',classification_status='configured_type_selected',classification_guidance=TASK_CLASSIFICATION_GUIDANCE)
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
                context_tool=next(t for t in tools if t['name']=='get_task_creation_context')
                self.assertIn(TASK_CLASSIFICATION_GUIDANCE,context_tool['description'])
                self.assertIn('classification_status',context_tool['outputSchema']['properties'])
                for method,field in [('resources/list','resources'),('resources/templates/list','resourceTemplates'),('prompts/list','prompts')]:
                    self.assertEqual(call(method).json()['result'][field],[])
                result=call('tools/call',{'name':'search_clients','arguments':{'query':'A'}}).json()['result']
                self.assertFalse(result.get('isError',False));self.assertEqual(result['structuredContent']['items'][0]['client_id'],'c1')
                self.assertEqual(forwarded,[('https://identity.example/internal/mcp/read','valid-token','search_clients',{'query':'A','limit':25,'offset':0})])
                result=call('tools/call',{'name':'get_task_creation_context','arguments':{'client_id':'c1','work_type':'Bookkeeping','task_type':'Ad hoc','task_name':'Monthly bookkeeping'}}).json()['result']
                self.assertFalse(result.get('isError',False))
                self.assertEqual(result['structuredContent']['template_ids'],['tpl1','tpl2'])
                self.assertEqual(result['structuredContent']['classification_guidance'],TASK_CLASSIFICATION_GUIDANCE)
                self.assertEqual(result['structuredContent']['classification_status'],'configured_type_selected')
                self.assertEqual(forwarded[-1][3]['work_type'],'Bookkeeping')
                self.assertEqual(forwarded[-1][3]['task_name'],'Monthly bookkeeping')
                for name,args in [('create_task',{}),('search_clients',{'employee_id':'other'}),('search_clients',{'limit':True})]:
                    result=call('tools/call',{'name':name,'arguments':args}).json()
                    self.assertTrue('error' in result or result.get('result',{}).get('isError'))
                self.assertEqual(len(forwarded),2)
                state['allow']=False
                self.assertEqual(call('tools/list').status_code,401)

if __name__=='__main__':unittest.main()
