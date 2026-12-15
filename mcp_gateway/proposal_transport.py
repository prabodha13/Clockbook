"""Pinned internal proposal RPC; operational approval is not reachable here."""
from urllib.parse import urlsplit
import httpx
from mcp_write_contracts import WRITE_CONTRACTS

MAX_RESPONSE=1024*1024


class ProposalUnavailable(Exception):
    pass


async def remote_proposal(endpoint,secret,token,tool,args,*,transport=None):
    try:
        p=urlsplit(endpoint)
        if not (p.scheme=='https' and p.hostname and not (p.username or p.password or p.fragment or p.query) and p.path=='/internal/mcp/proposal'):
            raise ValueError()
        if tool not in WRITE_CONTRACTS or not isinstance(token,str) or not token or len(token)>8192 or not token.isascii() or any(c.isspace() for c in token):
            raise ValueError()
        input_model,output_model=WRITE_CONTRACTS[tool]
        payload=input_model.model_validate(args).model_dump(mode='json')
        async with httpx.AsyncClient(timeout=httpx.Timeout(45,connect=5),follow_redirects=False,trust_env=False,transport=transport) as client:
            async with client.stream('POST',endpoint,headers={'Authorization':'Bearer '+token,'X-MCP-Gateway':secret,'Accept':'application/json'},json={'tool':tool,'arguments':payload}) as response:
                if response.status_code!=200:raise ValueError()
                body=bytearray()
                async for chunk in response.aiter_bytes():
                    if len(body)+len(chunk)>MAX_RESPONSE:raise ValueError()
                    body.extend(chunk)
        return output_model.model_validate_json(bytes(body))
    except Exception:
        raise ProposalUnavailable('Proposal unavailable. Review the requirements in ClockBook or prepare a new proposal.') from None
