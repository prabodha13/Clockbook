"""Public MCP resource server. Phase 2 read tools require an explicit opt-in."""
import os
from urllib.parse import urlsplit

from verification import verify_remote
from identity_endpoint import valid_identity_endpoint
from mcp.server.fastmcp import FastMCP
from mcp.server.auth.provider import AccessToken, TokenVerifier
from mcp.server.auth.settings import AuthSettings
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import AnyHttpUrl
from starlette.responses import JSONResponse

SCOPE = "clockbook:mcp:connect"


def https(name):
    value = os.environ[name]
    u = urlsplit(value)
    if u.scheme != "https" or not u.hostname or u.username or u.password or u.fragment or u.query:
        raise ValueError("Invalid HTTPS configuration")
    return value


class Verifier(TokenVerifier):
    def __init__(self, endpoint, secret, resource, client_id):
        self.endpoint, self.secret, self.resource, self.client_id = endpoint, secret, resource, client_id

    async def verify_token(self, token: str):
        expiry = await verify_remote(self.endpoint, self.secret, token)
        if expiry is None:
            return None
        return AccessToken(token=token, client_id=self.client_id, scopes=[SCOPE], expires_at=expiry,
                           resource=self.resource)


def build():
    if os.environ.get("CLOCKBOOK_MCP_PHASE1_ENABLED") != "true":
        raise RuntimeError("MCP disabled")
    resource, issuer = (https(k) for k in ("CLOCKBOOK_MCP_RESOURCE", "CLOCKBOOK_MCP_ISSUER"))
    endpoint = os.environ["CLOCKBOOK_MCP_VERIFY_URL"]
    if urlsplit(resource).path != "/mcp" or not valid_identity_endpoint(endpoint, "/internal/mcp/verify"):
        raise ValueError("Unexpected resource path")
    secret = os.environ["CLOCKBOOK_MCP_GATEWAY_SECRET"]
    client_id = os.environ["CLOCKBOOK_MCP_OAUTH_CLIENT"]
    if len(secret) < 43 or not secret.isascii() or not client_id:
        raise ValueError("Invalid service configuration")
    # Stateless requests must each pass live verification; no reusable MCP session grants.
    read_enabled = os.environ.get("CLOCKBOOK_MCP_PHASE2_ENABLED") == "true"
    proposal_enabled = os.environ.get("CLOCKBOOK_MCP_PHASE34_ENABLED") == "true"
    if proposal_enabled and not read_enabled:
        raise RuntimeError("MCP proposal tools require read tools")
    server_class = FastMCP
    if read_enabled:
        from read_tools import StrictReadMCP
        server_class = StrictReadMCP
    if proposal_enabled:
        from proposal_tools import StrictProposalMCP
        server_class = StrictProposalMCP
    server = server_class("ClockBook", stateless_http=True, json_response=True, max_request_body_size=65536, log_level="WARNING",
        auth=AuthSettings(issuer_url=AnyHttpUrl(issuer), resource_server_url=AnyHttpUrl(resource),
                          required_scopes=[SCOPE], validate_token_resource=True),
        token_verifier=Verifier(endpoint, secret, resource, client_id),
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=True,
            allowed_hosts=[urlsplit(resource).netloc], allowed_origins=["https://" + urlsplit(resource).netloc]))
    @server.custom_route("/health/ready", methods=["GET"])
    async def ready(request):
        return JSONResponse({"status": "ready"})

    # Default Phase 1 surface remains empty. Only fixed read tools are registered.
    if read_enabled:
        from read_tools import register_read_tools
        register_read_tools(server, endpoint.removesuffix("/verify") + "/read", secret)
    if proposal_enabled:
        from proposal_tools import register_proposal_tools
        register_proposal_tools(server, endpoint.removesuffix("/verify") + "/proposal", secret)
    return server.streamable_http_app()


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(build(), host="0.0.0.0", port=int(os.environ.get("PORT", "8000")), access_log=False, limit_concurrency=32, timeout_keep_alive=5)
