"""Strict read-only RPC to the pinned internal ClockBook identity service."""
from urllib.parse import urlsplit
import httpx
from mcp_phase2_contracts import CONTRACTS

MAX_RESPONSE=1024*1024


class ReadUnavailable(Exception):
    pass


def valid_endpoint(endpoint):
    p=urlsplit(endpoint)
    return (p.scheme=='https' and bool(p.hostname) and not (p.username or p.password or p.fragment or p.query)
            and p.path=='/internal/mcp/read')


async def remote_read(endpoint,secret,token,tool,args,*,transport=None):
    try:
        if not valid_endpoint(endpoint) or tool not in CONTRACTS or not isinstance(token,str) or not token or len(token)>8192 or not token.isascii() or any(c.isspace() for c in token):
            raise ReadUnavailable()
        request_schema,response_schema=CONTRACTS[tool]
        payload=request_schema.model_validate(args).model_dump(mode='json')
        # Existing Karbon helper is bounded to 24s, plus identity checks.
        async with httpx.AsyncClient(timeout=httpx.Timeout(45,connect=5),follow_redirects=False,trust_env=False,transport=transport) as client:
            async with client.stream('POST',endpoint,headers={'Authorization':'Bearer '+token,'X-MCP-Gateway':secret,'Accept':'application/json'},json={'tool':tool,'arguments':payload}) as response:
                if response.status_code!=200:raise ReadUnavailable()
                body=bytearray()
                async for chunk in response.aiter_bytes():
                    if len(body)+len(chunk)>MAX_RESPONSE:raise ReadUnavailable()
                    body.extend(chunk)
        result=response_schema.model_validate_json(bytes(body))
        # Extra fields fail closed instead of being silently stripped. The backend
        # owns every projection; the public gateway independently validates it.
        return result
    except Exception:
        raise ReadUnavailable('Requested information is unavailable. Check your access, or retry with a smaller page.') from None
