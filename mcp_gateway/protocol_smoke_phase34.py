"""Actual SDK surface verification; mocked transport and identity, no real writes."""
import os,time,unittest
from unittest.mock import patch
from starlette.testclient import TestClient
from server import build
from protocol_smoke import ENV
from mcp_phase2_contracts import CONTRACTS,TASK_CLASSIFICATION_GUIDANCE
from mcp_write_contracts import WRITE_CONTRACTS,ProposalResult,PendingProposalsResult

class ProposalProtocolTest(unittest.TestCase):
    def test_proposal_surface(self):
        calls=[]
        async def verify(endpoint,secret,token):
            return int(time.time())+300 if token=='valid-token' else None
        async def proposal(endpoint,secret,token,name,args):
            calls.append((name,args))
            if name=='get_my_pending_proposals':return PendingProposalsResult(as_of=int(time.time()),partial=False,proposals=[])
            return ProposalResult(proposal_id='mcp_'+'a'*32,status='awaiting_confirmation',expires_at=int(time.time())+300,items=[],results=[],instruction='Review and approve this proposal in ClockBook Planner.')
        with patch.dict(os.environ,{**ENV,'CLOCKBOOK_MCP_PHASE2_ENABLED':'true','CLOCKBOOK_MCP_PHASE34_ENABLED':'true'}),patch('server.verify_remote',verify),patch('proposal_tools.remote_proposal',proposal):
            with TestClient(build(),base_url='https://mcp.example') as client:
                headers={'Accept':'application/json, text/event-stream','Authorization':'Bearer valid-token','MCP-Protocol-Version':'2025-11-25'}
                def call(method,params=None):
                    return client.post('/mcp',headers=headers,json={'jsonrpc':'2.0','id':1,'method':method,'params':params or {}}).json()
                self.assertIn('result',call('initialize',{'protocolVersion':'2025-11-25','capabilities':{},'clientInfo':{'name':'smoke','version':'1'}}))
                tools=call('tools/list')['result']['tools']
                self.assertEqual({t['name'] for t in tools},set(CONTRACTS)|set(WRITE_CONTRACTS))
                for t in tools:
                    self.assertFalse(t['inputSchema']['additionalProperties']);self.assertFalse(t['outputSchema']['additionalProperties'])
                creation=next(t for t in tools if t['name']=='prepare_task_creation')
                self.assertIn(TASK_CLASSIFICATION_GUIDANCE,creation['description'])
                self.assertIn('ask the employee which applies before creating any proposal',creation['description'])
                pending=next(t for t in tools if t['name']=='get_my_pending_proposals')
                self.assertTrue(pending['annotations']['readOnlyHint'])
                self.assertFalse(pending['annotations']['destructiveHint'])
                self.assertTrue(pending['annotations']['idempotentHint'])
                self.assertEqual(pending['inputSchema']['properties'],{})
                result=call('tools/call',{'name':'get_my_pending_proposals','arguments':{}})['result']
                self.assertFalse(result.get('isError',False))
                self.assertEqual(result['structuredContent']['proposals'],[])
                self.assertFalse(result['structuredContent']['partial'])
                args={'request_id':'request_123','tasks':[{'kind':'ordinary','client_id':'client1','name':'Review invoices','work_role':'Accounting Associate','task_type':'Bookkeeping','work_type':'Bookkeeping','template_task_id':'template_task1'}]}
                setup={'request_id':'request_setup_123','tasks':[{'kind':'template_setup','client_id':'client1','name':'Bookkeeping','work_type':'Bookkeeping'}]}
                plan={'request_id':'request_plan_123','moves':[{'task_id':'task1','expected_planned_date':None,'new_planned_date':'2026-12-17'}]}
                for name,arguments in [('prepare_task_creation',args),('prepare_task_creation',setup),('prepare_work_plan',plan),('execute_approved_action',{'proposal_id':'mcp_'+'a'*32})]:
                    result=call('tools/call',{'name':name,'arguments':arguments})['result']
                    self.assertFalse(result.get('isError',False));self.assertEqual(result['structuredContent']['status'],'awaiting_confirmation')
                for name,arguments in [('get_my_pending_proposals',{'tenant_id':'foreign'}),('get_my_pending_proposals',{'confirm':True}),('approve_proposal',{}),('add_bank_account',{}),('complete_template_setup',{}),('execute_approved_action',{'proposal_id':'mcp_'+'a'*32,'confirm':True}),('submit_task',{})]:
                    result=call('tools/call',{'name':name,'arguments':arguments})
                    self.assertTrue('error' in result or result.get('result',{}).get('isError'))
                self.assertEqual(calls[1][1]['tasks'][0]['work_type'],'Bookkeeping')
                self.assertEqual(calls[1][1]['tasks'][0]['template_task_id'],'template_task1')
                self.assertEqual(calls[2][1]['tasks'][0]['kind'],'template_setup')
                self.assertEqual([name for name,_ in calls],['get_my_pending_proposals','prepare_task_creation','prepare_task_creation','prepare_work_plan','execute_approved_action'])
if __name__=='__main__':unittest.main()
