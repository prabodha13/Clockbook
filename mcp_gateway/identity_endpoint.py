"""Pin RPC credentials to an explicitly configured HTTPS or Railway private endpoint."""
import os
import re
from urllib.parse import urlsplit

PRIVATE_HOST = re.compile(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.railway\.internal')


def valid_identity_endpoint(endpoint, path):
    """Default HTTPS only. Opt-in private mode permits only Railway's encrypted
    environment-local WireGuard network, never arbitrary HTTP destinations."""
    try:
        if not isinstance(endpoint,str) or not endpoint.isascii() or any(c.isspace() or ord(c)<32 for c in endpoint):
            return False
        p=urlsplit(endpoint)
        if not p.hostname or p.username is not None or p.password is not None or p.fragment or p.query or p.path!=path:
            return False
        mode=os.environ.get('CLOCKBOOK_MCP_REQUIRE_PRIVATE_IDENTITY','false')
        if mode=='false':
            return p.scheme=='https' and (p.port is None or 1<=p.port<=65535)
        if mode=='true':
            return bool(os.environ.get('RAILWAY_ENVIRONMENT_ID') and p.scheme=='http'
                        and PRIVATE_HOST.fullmatch(p.hostname) and p.port and 1<=p.port<=65535)
        return False
    except (ValueError,TypeError):
        return False
