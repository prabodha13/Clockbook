"""Operator-only OAuth compatibility check. Does not modify ClockBook records.

Run in the identity service's environment, with an actual short-lived test access
 token obtained through the configured Claude OAuth client. Never put it on the
 command line. Metadata and introspection checks alone are not a live MCP handshake.
"""
import asyncio
import getpass
import sys
import time
from urllib.parse import urlsplit, urlunsplit

import httpx
from mcp_phase1_identity import Config, SCOPE, https_url, validate_claims


def discovery_urls(issuer):
    p = urlsplit(https_url(issuer))
    # RFC 8414 inserts the well-known suffix before an issuer path; OIDC appends it.
    oauth = urlunsplit((p.scheme, p.netloc, '/.well-known/oauth-authorization-server' + p.path.rstrip('/'), '', ''))
    oidc = issuer.rstrip('/') + '/.well-known/openid-configuration'
    return list(dict.fromkeys([oauth, oidc]))


def validate_metadata(metadata, cfg):
    if not isinstance(metadata, dict) or metadata.get('issuer') != cfg.issuer:
        raise ValueError('Issuer discovery mismatch')
    for key in ('authorization_endpoint', 'token_endpoint', 'introspection_endpoint'):
        https_url(metadata.get(key, ''), endpoint=True)
    if metadata['introspection_endpoint'] != cfg.introspection_url:
        raise ValueError('Introspection endpoint mismatch')
    checks = [('code_challenge_methods_supported', 'S256'),
              ('response_types_supported', 'code'),
              ('grant_types_supported', 'authorization_code'),
              ('grant_types_supported', 'refresh_token'),
              ('scopes_supported', SCOPE)]
    for key, required in checks:
        values = metadata.get(key)
        if not isinstance(values, list) or required not in values:
            raise ValueError('Required OAuth capability not advertised: ' + key)
    methods = metadata.get('introspection_endpoint_auth_methods_supported', ['client_secret_basic'])
    if not isinstance(methods, list) or 'client_secret_basic' not in methods:
        raise ValueError('Configured introspection authentication unsupported')
    return True


async def preflight(cfg, token=None, *, transport=None, clock=time.time):
    async with httpx.AsyncClient(timeout=8, follow_redirects=False, trust_env=False, transport=transport) as client:
        discovered = False
        for url in discovery_urls(cfg.issuer):
            response = await client.get(url, headers={'Accept': 'application/json'})
            if response.status_code == 404:
                continue
            if response.status_code != 200 or len(response.content) > 65536:
                raise ValueError('OAuth discovery unavailable or invalid')
            validate_metadata(response.json(), cfg)
            discovered = True
            break
        if not discovered:
            raise ValueError('OAuth metadata not found')
        if token is None:
            return {'metadata': True, 'token': False}
        if not isinstance(token, str) or not token or len(token) > 8192 or not token.isascii() or any(c.isspace() for c in token):
            raise ValueError('Invalid test token')
        response = await client.post(cfg.introspection_url,
            auth=(cfg.introspection_client, cfg.introspection_secret),
            data={'token': token, 'token_type_hint': 'access_token'}, headers={'Accept': 'application/json'})
        if response.status_code != 200 or len(response.content) > 65536:
            raise ValueError('OAuth token introspection unavailable')
        if validate_claims(response.json(), cfg, int(clock())) is None:
            raise ValueError('Test token does not meet the ClockBook security contract')
        return {'metadata': True, 'token': True}


def main():
    try:
        cfg = Config.from_env()
        if cfg is None:
            raise ValueError('Configure the isolated identity service first')
        # Metadata-only checks can run without a token; never accept a token in argv/env.
        args = sys.argv[1:]
        if args not in ([], ['--metadata-only']):
            raise ValueError('Use --metadata-only or run interactively')
        if not args and not sys.stdin.isatty():
            raise ValueError('An interactive terminal is required for token testing')
        token = None if args else getpass.getpass('Short-lived test access token (hidden): ')
        result = asyncio.run(preflight(cfg, token))
        print('OAuth discovery validated. ' + ('Test token validated.' if result['token'] else 'Test token not checked.'))
        return 0
    except (ValueError, TypeError, httpx.HTTPError, EOFError):
        # Provider response bodies, URL parameters and credentials must not be echoed.
        print('OAuth preflight failed. Verify provider configuration and token contract.', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
