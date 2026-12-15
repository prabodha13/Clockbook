"""The public gateway does not trust even the private reader's response."""
import asyncio
import importlib.util
import json
from pathlib import Path

import httpx
import pytest

spec = importlib.util.spec_from_file_location('phase2_transport', Path(__file__).resolve().parents[1] / 'mcp_gateway/read_transport.py')
transport = importlib.util.module_from_spec(spec)
spec.loader.exec_module(transport)
URL = 'https://identity.example/internal/mcp/read'
SAFE = {'items':[{'client_id':'c1','name':'Client A','code':'A'}], 'next_offset':None,'partial':False}


def run(handler, *, endpoint=URL, tool='search_clients', args=None, token='employee-token'):
    return asyncio.run(transport.remote_read(endpoint,'s'*48,token,tool,{} if args is None else args,transport=httpx.MockTransport(handler)))


def test_forward_only_original_employee_token_and_validated_arguments():
    def handler(request):
        assert str(request.url)==URL and request.method=='POST'
        assert request.headers['authorization']=='Bearer employee-token'
        assert request.headers['x-mcp-gateway']=='s'*48
        assert json.loads(request.content)=={'tool':'search_clients','arguments':{'query':'A','limit':25,'offset':0}}
        return httpx.Response(200,json=SAFE)
    assert run(handler,args={'query':'A'}).model_dump()==SAFE


@pytest.mark.parametrize('body',[
    {'items':[{'client_id':'c1','name':'Client A','code':'A','role':'admin'}]},
    {'items':[{'client_id':'c1','name':'Super Admin','code':'A'}]},
    {'items':[{'client_id':'c1','name':'someone@example.com','code':'A'}]},
    {**SAFE,'tenant_id':'t1'},
    {**SAFE,'partial':'false'},
    {'items':[{'client_id':'c1','name':'Client A'}]},
])
def test_response_schema_fails_closed(body):
    with pytest.raises(transport.ReadUnavailable,match='Requested information is unavailable'):
        run(lambda request:httpx.Response(200,json=body))


@pytest.mark.parametrize('status,content',[(401,b'private credential'),(503,b'internal SQL'),(200,b'bad JSON'),(200,b'x'*(1024*1024+1))])
def test_errors_and_size_sanitized(status,content):
    with pytest.raises(transport.ReadUnavailable) as exc:
        run(lambda request:httpx.Response(status,content=content))
    assert str(exc.value)=='Requested information is unavailable. Check your access, or retry with a smaller page.'


def test_redirect_never_forwards_credentials():
    calls=[]
    def handler(request):
        calls.append(str(request.url))
        return httpx.Response(307,headers={'Location':'https://outside.example/collect'})
    with pytest.raises(transport.ReadUnavailable):run(handler)
    assert calls==[URL]


@pytest.mark.parametrize('kwargs',[{'endpoint':'http://identity.example/internal/mcp/read'}, {'endpoint':URL+'?x=1'}, {'endpoint':'https://identity.example/api/tasks'}, {'tool':'create_task'}, {'args':{'employee_id':'other'}}, {'args':{'limit':True}}, {'token':'invalid token'}])
def test_invalid_requests_never_reach_reader(kwargs):
    calls=[]
    def handler(request):
        calls.append(request)
        return httpx.Response(200,json=SAFE)
    with pytest.raises(transport.ReadUnavailable):run(handler,**kwargs)
    assert calls==[]
