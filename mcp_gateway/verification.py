"""Only the MCP identity service may authorise a token. No data or DB access."""
import time
import httpx
from identity_endpoint import valid_identity_endpoint


async def verify_remote(endpoint, secret, token, *, transport=None, clock=time.time):
    if not isinstance(token, str) or not token or len(token) > 8192 or not token.isascii() or any(c.isspace() for c in token):
        return None
    try:
        if not valid_identity_endpoint(endpoint, "/internal/mcp/verify"):
            return None
        async with httpx.AsyncClient(timeout=8, follow_redirects=False, trust_env=False, transport=transport) as client:
            response = await client.post(endpoint, headers={
                "Authorization": "Bearer " + token, "X-MCP-Gateway": secret})
        if response.status_code != 200 or len(response.content) > 1024:
            return None
        result = response.json()
        if not isinstance(result, dict) or set(result) != {"authorized", "expires_at"} or result["authorized"] is not True:
            return None
        expiry = result["expires_at"]
        now = clock()
        return expiry if type(expiry) is int and now < expiry <= now + 600 else None
    except (httpx.HTTPError, ValueError, TypeError):
        return None
