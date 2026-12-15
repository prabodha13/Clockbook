"""Gateway transport verification is testable without loading the MCP SDK."""
import asyncio
import importlib.util
from pathlib import Path

import httpx
import pytest

path = Path(__file__).resolve().parents[1] / 'mcp_gateway' / 'verification.py'
spec = importlib.util.spec_from_file_location('mcp_remote_verification', path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

URL='https://identity.example/internal/mcp/verify'
NOW=1800000000


def invoke(handler, token='access-token'):
    return asyncio.run(module.verify_remote(URL,'s'*48,token,transport=httpx.MockTransport(handler),clock=lambda:NOW))


def test_rechecks_each_request_and_sends_only_credentials_to_pinned_identity():
    seen=[]
    def handler(request):
        assert str(request.url)==URL
        assert request.headers['authorization']=='Bearer access-token'
        assert request.headers['x-mcp-gateway']=='s'*48
        assert request.method=='POST' and not request.content
        seen.append(request)
        return httpx.Response(200,json={'authorized':True,'expires_at':NOW+300}) if len(seen)==1 else httpx.Response(401,json={'authorized':False})
    assert invoke(handler)==NOW+300
    assert invoke(handler) is None
    assert len(seen)==2


@pytest.mark.parametrize('payload',[
    {'authorized':True,'expires_at':NOW}, {'authorized':True,'expires_at':NOW+601},
    {'authorized':True,'expires_at':True}, {'authorized':False,'expires_at':NOW+300},
    {'authorized':1,'expires_at':NOW+300}, {'authorized':True,'expires_at':NOW+300,'role':'super_admin'},
    {'authorized':True}, [], {'authorized':True,'expires_at':'1800000300'},
])
def test_malformed_or_overbroad_response_denied(payload):
    assert invoke(lambda request:httpx.Response(200,json=payload)) is None


def test_redirect_never_followed():
    seen=[]
    def handler(request):
        seen.append(str(request.url))
        return httpx.Response(307,headers={'location':'https://evil.example/steal'})
    assert invoke(handler) is None
    assert seen==[URL]


def test_outage_and_invalid_token():
    def handler(request): raise httpx.ConnectError('secret diagnostic')
    assert invoke(handler) is None
    def never(request): pytest.fail('must not contact identity service')
    for token in ('','x y','x\nabc','x'*8193, 'é'):
        assert invoke(never,token) is None
