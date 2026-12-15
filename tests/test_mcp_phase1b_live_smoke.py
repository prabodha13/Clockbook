import importlib.util
import json
from pathlib import Path

import httpx
import pytest

spec=importlib.util.spec_from_file_location('mcp_live_smoke',Path(__file__).resolve().parents[1]/'mcp_gateway/live_smoke.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
RESOURCE='https://mcp.example/mcp';ISSUER='https://issuer.example/realms/clockbook'


def simulate(*, deny=False, leaked=False, wrong_metadata=False):
    def handler(req):
        if req.method=='GET':
            assert 'authorization' not in req.headers
            return httpx.Response(200,json={'resource':RESOURCE,'authorization_servers':[ISSUER], 'scopes_supported':['clockbook:mcp:connect'] if not wrong_metadata else ['admin']})
        data=json.loads(req.content)
        if 'authorization' not in req.headers: return httpx.Response(401,headers={'www-authenticate':'Bearer resource_metadata="https://mcp.example/.well-known/oauth-protected-resource/mcp"'})
        assert req.headers['authorization']=='Bearer test-token'
        if deny: return httpx.Response(401)
        method=data['method']
        if method=='notifications/initialized': return httpx.Response(202)
        if method=='initialize': result={'protocolVersion':module.VERSION}
        else:
            field={'tools/list':'tools','resources/list':'resources','resources/templates/list':'resourceTemplates','prompts/list':'prompts'}[method]
            result={field:[{'name':'unexpected'}] if leaked and field=='tools' else []}
        return httpx.Response(200,json={'jsonrpc':'2.0','id':data['id'],'result':result})
    return httpx.MockTransport(handler)


def test_live_smoke_protocol_contract():
    assert module.smoke(RESOURCE,ISSUER,'test-token',transport=simulate()).endswith('verified')
    assert module.smoke(RESOURCE,ISSUER,'test-token',expect_denied=True,transport=simulate(deny=True)).endswith('denied')


@pytest.mark.parametrize('kwargs',[{'leaked':True},{'wrong_metadata':True},{'deny':True}])
def test_unexpected_surface_or_response_rejected(kwargs):
    with pytest.raises(ValueError): module.smoke(RESOURCE,ISSUER,'test-token',transport=simulate(**kwargs))


def test_revocation_must_reject():
    with pytest.raises(ValueError): module.smoke(RESOURCE,ISSUER,'test-token',expect_denied=True,transport=simulate())
