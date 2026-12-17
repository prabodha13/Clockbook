import asyncio
import httpx
import pytest
from identity_endpoint import valid_identity_endpoint
from verification import verify_remote
from read_transport import remote_read,ReadUnavailable
from proposal_transport import remote_proposal,ProposalUnavailable

BASE='http://mcp-identity.railway.internal:8080'
VERIFY='/internal/mcp/verify'
READ='/internal/mcp/read'
PROPOSAL='/internal/mcp/proposal'
NOW=1800000000


def test_default_https_no_private_http(monkeypatch):
    monkeypatch.delenv('CLOCKBOOK_MCP_REQUIRE_PRIVATE_IDENTITY',raising=False)
    assert valid_identity_endpoint('https://identity.example'+VERIFY,VERIFY)
    assert not valid_identity_endpoint(BASE+VERIFY,VERIFY)


@pytest.mark.parametrize('url',[
    'https://identity.example/internal/mcp/verify',
    'http://identity.example:8080/internal/mcp/verify',
    'http://mcp-identity.railway.internal.evil.example:8080/internal/mcp/verify',
    'http://mcp-identity.railway.internal/internal/mcp/verify',
    'http://user@mcp-identity.railway.internal:8080/internal/mcp/verify',
    'http://mcp-identity.railway.internal:8080/internal/mcp/verify?redirect=1',
    'http://mcp-identity.railway.internal:8080/api/tasks',
    'http://localhost:8080/internal/mcp/verify',
    'http://127.0.0.1:8080/internal/mcp/verify',
    'http://mcp-identity.railway.internal:99999/internal/mcp/verify',
])
def test_private_mode_denies_other_targets(monkeypatch,url):
    monkeypatch.setenv('CLOCKBOOK_MCP_REQUIRE_PRIVATE_IDENTITY','true')
    monkeypatch.setenv('RAILWAY_ENVIRONMENT_ID','test-env')
    assert not valid_identity_endpoint(url,VERIFY)


def test_private_mode_requires_railway_and_exact_mode(monkeypatch):
    monkeypatch.setenv('CLOCKBOOK_MCP_REQUIRE_PRIVATE_IDENTITY','true')
    monkeypatch.delenv('RAILWAY_ENVIRONMENT_ID',raising=False)
    assert not valid_identity_endpoint(BASE+VERIFY,VERIFY)
    monkeypatch.setenv('RAILWAY_ENVIRONMENT_ID','test-env')
    assert valid_identity_endpoint(BASE+VERIFY,VERIFY)
    monkeypatch.setenv('CLOCKBOOK_MCP_REQUIRE_PRIVATE_IDENTITY','True')
    assert not valid_identity_endpoint(BASE+VERIFY,VERIFY)
    assert not valid_identity_endpoint('https://identity.example'+VERIFY,VERIFY)


def test_all_rpc_credentials_only_private_target_and_redirect_denied(monkeypatch):
    monkeypatch.setenv('CLOCKBOOK_MCP_REQUIRE_PRIVATE_IDENTITY','true')
    monkeypatch.setenv('RAILWAY_ENVIRONMENT_ID','test-env')
    seen=[]
    def handler(req):
        seen.append(str(req.url))
        assert req.headers['authorization']=='Bearer employee-token'
        assert req.headers['x-mcp-gateway']=='s'*48
        if req.url.path==VERIFY:return httpx.Response(200,json={'authorized':True,'expires_at':NOW+300})
        if req.url.path==READ:return httpx.Response(200,json={'items':[],'next_offset':None,'partial':False})
        return httpx.Response(200,json={'proposal_id':'mcp_'+'a'*32,'status':'awaiting_confirmation','expires_at':NOW+300,'items':[],'results':[],'instruction':'Review and approve this proposal in ClockBook Planner.'})
    transport=httpx.MockTransport(handler)
    assert asyncio.run(verify_remote(BASE+VERIFY,'s'*48,'employee-token',transport=transport,clock=lambda:NOW))==NOW+300
    assert asyncio.run(remote_read(BASE+READ,'s'*48,'employee-token','search_clients',{},transport=transport)).items==[]
    assert asyncio.run(remote_proposal(BASE+PROPOSAL,'s'*48,'employee-token','execute_approved_action',{'proposal_id':'mcp_'+'a'*32},transport=transport)).status=='awaiting_confirmation'
    assert seen==[BASE+VERIFY,BASE+READ,BASE+PROPOSAL]
    def redirect(req):
        seen.append(str(req.url))
        return httpx.Response(307,headers={'Location':'https://outside.example/collect'})
    transport=httpx.MockTransport(redirect)
    assert asyncio.run(verify_remote(BASE+VERIFY,'s'*48,'employee-token',transport=transport,clock=lambda:NOW)) is None
    with pytest.raises(ReadUnavailable):asyncio.run(remote_read(BASE+READ,'s'*48,'employee-token','search_clients',{},transport=transport))
    with pytest.raises(ProposalUnavailable):asyncio.run(remote_proposal(BASE+PROPOSAL,'s'*48,'employee-token','execute_approved_action',{'proposal_id':'mcp_'+'a'*32},transport=transport))
    assert seen==[BASE+VERIFY,BASE+READ,BASE+PROPOSAL]*2


def test_pending_discovery_private_read_contract(monkeypatch):
    import json
    monkeypatch.setenv('CLOCKBOOK_MCP_REQUIRE_PRIVATE_IDENTITY','true')
    monkeypatch.setenv('RAILWAY_ENVIRONMENT_ID','test-env')
    seen=[]
    def handler(req):
        seen.append(str(req.url))
        assert req.headers['authorization']=='Bearer employee-token'
        assert req.headers['x-mcp-gateway']=='s'*48
        assert json.loads(req.content)=={'tool':'get_my_pending_proposals','arguments':{}}
        return httpx.Response(200,json={'as_of':NOW,'partial':False,'proposals':[]})
    transport=httpx.MockTransport(handler)
    result=asyncio.run(remote_proposal(BASE+PROPOSAL,'s'*48,'employee-token','get_my_pending_proposals',{},transport=transport))
    assert result.proposals==[] and not result.partial
    with pytest.raises(ProposalUnavailable):
        asyncio.run(remote_proposal(BASE+PROPOSAL,'s'*48,'employee-token','get_my_pending_proposals',{'member_id':'other'},transport=transport))
    assert seen==[BASE+PROPOSAL]
    def unsafe(req):
        return httpx.Response(200,json={'as_of':NOW,'partial':False,'proposals':[],'digest':'0'*64})
    with pytest.raises(ProposalUnavailable):
        asyncio.run(remote_proposal(BASE+PROPOSAL,'s'*48,'employee-token','get_my_pending_proposals',{},transport=httpx.MockTransport(unsafe)))
