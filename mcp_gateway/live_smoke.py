"""Live staging-only check. No business tools, no writes, no token output.

python mcp_gateway/live_smoke.py https://mcp-staging.example/mcp
Repeat with --expect-denied after revocation, using the same access token.
Requires an actual short-lived access token issued to the registered Claude client.
"""
import argparse
import getpass
import sys
from urllib.parse import urlsplit

import httpx

SCOPE = 'clockbook:mcp:connect'
VERSION = '2025-11-25'


def smoke(resource, issuer, token, *, expect_denied=False, transport=None):
    p = urlsplit(resource)
    if p.scheme != 'https' or not p.hostname or p.username or p.password or p.query or p.fragment or p.path != '/mcp':
        raise ValueError('Expected the exact HTTPS MCP resource URL')
    q = urlsplit(issuer)
    if q.scheme != 'https' or not q.hostname or q.username or q.password or q.query or q.fragment:
        raise ValueError('Expected the configured HTTPS issuer')
    if not isinstance(token, str) or not token or len(token) > 8192 or not token.isascii() or any(c.isspace() for c in token):
        raise ValueError('Invalid token')
    with httpx.Client(timeout=15, follow_redirects=False, trust_env=False, transport=transport) as client:
        metadata = client.get(f'{p.scheme}://{p.netloc}/.well-known/oauth-protected-resource/mcp')
        if metadata.status_code != 200 or len(metadata.content) > 65536:
            raise ValueError('Protected resource discovery failed')
        data = metadata.json()
        if data.get('resource') != resource or data.get('authorization_servers') != [issuer] or data.get('scopes_supported') != [SCOPE]:
            raise ValueError('Unexpected protected resource metadata')
        headers = {'Accept': 'application/json, text/event-stream', 'MCP-Protocol-Version': VERSION}
        init = {'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':VERSION,'capabilities':{},'clientInfo':{'name':'ClockBook staging smoke','version':'1'}}}
        unauth = client.post(resource, headers=headers, json=init)
        if unauth.status_code != 401 or 'resource_metadata' not in unauth.headers.get('www-authenticate',''):
            raise ValueError('Unauthenticated request was not challenged')
        headers['Authorization'] = 'Bearer ' + token
        result = client.post(resource, headers=headers, json=init)
        if expect_denied:
            if result.status_code not in (401,403):
                raise ValueError('Revoked access was not denied')
            return 'Revoked or disabled access denied'
        if result.status_code != 200 or len(result.content) > 65536:
            raise ValueError('Authenticated MCP initialization failed')
        body = result.json()
        if 'error' in body or 'result' not in body:
            raise ValueError('MCP initialization failed')
        if body['result'].get('protocolVersion') != VERSION:
            raise ValueError('Unexpected MCP protocol version')
        initialized = client.post(resource,headers=headers,json={'jsonrpc':'2.0','method':'notifications/initialized'})
        if initialized.status_code not in (200,202,204):
            raise ValueError('MCP initialized notification failed')
        for i, (method, field) in enumerate([('tools/list','tools'),('resources/list','resources'),('resources/templates/list','resourceTemplates'),('prompts/list','prompts')], 2):
            response = client.post(resource,headers=headers,json={'jsonrpc':'2.0','id':i,'method':method,'params':{}})
            if response.status_code != 200 or len(response.content) > 65536 or response.json().get('result',{}).get(field) != []:
                raise ValueError('Unexpected MCP capability surface')
        return 'OAuth authentication and empty MCP capability surface verified'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('resource')
    parser.add_argument('--issuer', required=True)
    parser.add_argument('--expect-denied',action='store_true')
    args=parser.parse_args()
    if not sys.stdin.isatty():
        print('Interactive terminal required',file=sys.stderr); return 1
    try:
        token=getpass.getpass('Short-lived test token (hidden): ')
        print(smoke(args.resource,args.issuer,token,expect_denied=args.expect_denied)); return 0
    except (ValueError,TypeError,KeyError,AttributeError,httpx.HTTPError,EOFError):
        print('Live smoke test failed. Review staging configuration without sharing tokens or response bodies.',file=sys.stderr); return 1


if __name__=='__main__':
    raise SystemExit(main())
