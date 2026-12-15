import asyncio
import httpx
import pytest
from mcp_phase1_identity import Config, SCOPE, validate_claims
from mcp_phase1_preflight import discovery_urls, preflight, validate_metadata

CFG=Config('https://id.example/realms/clockbook','https://mcp.example/mcp','claude','https://id.example/realms/clockbook/introspect','verifier','secret','s'*48)
NOW=1800000000
META={'issuer':CFG.issuer,'authorization_endpoint':CFG.issuer+'/authorize','token_endpoint':CFG.issuer+'/token',
      'introspection_endpoint':CFG.introspection_url,'code_challenge_methods_supported':['S256'],
      'response_types_supported':['code'],'grant_types_supported':['authorization_code','refresh_token'],
      'scopes_supported':[SCOPE,'offline_access'],'introspection_endpoint_auth_methods_supported':['client_secret_basic']}
TOKEN={'active':True,'iss':CFG.issuer,'client_id':CFG.oauth_client,'token_type':'Bearer','aud':CFG.resource,
       'scope':SCOPE+' offline_access','sub':'employee','iat':NOW-1,'exp':NOW+299}


def test_discovery_and_refresh_scope():
    assert discovery_urls(CFG.issuer)==['https://id.example/.well-known/oauth-authorization-server/realms/clockbook','https://id.example/realms/clockbook/.well-known/openid-configuration']
    assert validate_metadata(META,CFG)
    assert validate_claims(TOKEN,CFG,NOW)
    assert validate_claims(TOKEN|{'scope':SCOPE+' offline_access admin'},CFG,NOW) is None
    assert validate_claims(TOKEN|{'scope':'offline_access'},CFG,NOW) is None


@pytest.mark.parametrize('patch',[{'issuer':'https://wrong.example'},{'authorization_endpoint':'http://id.example/authorize'},
 {'introspection_endpoint':'https://other.example/check'},{'code_challenge_methods_supported':['plain']},
 {'grant_types_supported':['authorization_code']},{'scopes_supported':['other']}, {'response_types_supported':'code'},
 {'introspection_endpoint_auth_methods_supported':['none']}])
def test_invalid_provider_metadata(patch):
    with pytest.raises(ValueError): validate_metadata(META|patch,CFG)


def test_metadata_and_token_checks():
    seen=[]
    def handler(req):
        seen.append(str(req.url));
        if req.method=='GET':
            assert 'authorization' not in req.headers
            return httpx.Response(404) if 'oauth-authorization-server' in str(req.url) else httpx.Response(200,json=META)
        assert str(req.url)==CFG.introspection_url and req.headers['authorization'].startswith('Basic ')
        assert b'token=test-token' in req.content
        return httpx.Response(200,json=TOKEN)
    assert asyncio.run(preflight(CFG,'test-token',transport=httpx.MockTransport(handler),clock=lambda:NOW))=={'metadata':True,'token':True}
    assert len(seen)==3
    seen.clear()
    assert asyncio.run(preflight(CFG,transport=httpx.MockTransport(handler),clock=lambda:NOW))=={'metadata':True,'token':False}
    assert len(seen)==2


def test_redirect_or_wrong_audience_fails_closed():
    def redirect(req): return httpx.Response(307,headers={'location':'https://evil.example'})
    with pytest.raises(ValueError): asyncio.run(preflight(CFG,'test-token',transport=httpx.MockTransport(redirect)))
    def wrong(req): return httpx.Response(200,json=META if req.method=='GET' else TOKEN|{'aud':'other'})
    with pytest.raises(ValueError): asyncio.run(preflight(CFG,'test-token',transport=httpx.MockTransport(wrong),clock=lambda:NOW))
