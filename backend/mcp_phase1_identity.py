"""Opt-in MCP identity verifier. Phase 2 registers a separate, gated read adapter.
Run as a separate backend process, never as the public MCP gateway.
"""
import hashlib
import hmac
import json
import os
import time
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

import models
from database import SessionLocal

from mcp_phase1_policy import ENABLE_KEY, GRANT_PREFIX, EPOCH_KEY, setting, member_grants

SCOPE = "clockbook:mcp:connect"


def https_url(value, *, endpoint=False):
    p = urlsplit(value)
    if p.scheme != "https" or not p.hostname or p.username or p.password or p.fragment or p.query:
        raise ValueError("HTTPS configuration required")
    if endpoint and not p.path.rstrip("/"):
        raise ValueError("Endpoint path required")
    return value


@dataclass(frozen=True)
class Config:
    issuer: str
    resource: str
    oauth_client: str
    introspection_url: str
    introspection_client: str
    introspection_secret: str
    gateway_secret: str
    require_introspection_audience: bool = False

    @classmethod
    def from_env(cls):
        if os.environ.get("CLOCKBOOK_MCP_PHASE1_ENABLED") != "true":
            return None
        if not os.environ.get("DATABASE_URL", "").startswith(("postgresql://", "postgres://", "postgresql+psycopg2://")):
            raise ValueError("Explicit PostgreSQL database configuration required")
        audience_mode = os.environ.get("CLOCKBOOK_MCP_REQUIRE_INTROSPECTION_AUDIENCE", "false")
        if audience_mode not in ("true", "false"):
            raise ValueError("Invalid MCP audience configuration")
        config = cls(*(os.environ.get("CLOCKBOOK_MCP_" + key, "") for key in (
            "ISSUER", "RESOURCE", "OAUTH_CLIENT", "INTROSPECTION_URL", "INTROSPECTION_CLIENT",
            "INTROSPECTION_SECRET", "GATEWAY_SECRET")), require_introspection_audience=audience_mode=="true")
        https_url(config.issuer)
        https_url(config.resource, endpoint=True)
        https_url(config.introspection_url, endpoint=True)
        if (not config.oauth_client or not config.introspection_client or not config.introspection_secret
                or len(config.gateway_secret) < 43 or not config.gateway_secret.isascii()
                or config.introspection_secret == config.gateway_secret):
            raise ValueError("Incomplete MCP configuration")
        if config.require_introspection_audience and config.introspection_client in (config.resource, config.oauth_client):
            raise ValueError("A dedicated introspection client is required")
        return config


def subject_key(issuer, subject):
    return GRANT_PREFIX + hashlib.sha256(json.dumps([issuer, subject], separators=(",", ":")).encode()).hexdigest()


def validate_claims(claims, cfg, now):
    """RFC 7662 trusted response. Deliberately require explicit issuer/audience/client/iat."""
    if not isinstance(claims, dict) or claims.get("active") is not True:
        return None
    if claims.get("iss") != cfg.issuer or claims.get("client_id") != cfg.oauth_client:
        return None
    if not isinstance(claims.get("token_type"), str) or claims["token_type"].lower() != "bearer":
        return None
    audience = claims.get("aud")
    # Strict default: one resource audience. Modern Keycloak additionally requires
    # the dedicated confidential introspection client to be a token audience.
    # In that explicitly configured mode ONLY the exact two audiences are allowed.
    if cfg.require_introspection_audience:
        expected = (cfg.resource, cfg.introspection_client)
        if (cfg.introspection_client in (cfg.resource, cfg.oauth_client)
                or not isinstance(audience, list) or len(audience) != 2
                or audience not in [list(expected), list(reversed(expected))]):
            return None
    elif audience != cfg.resource and audience != [cfg.resource]:
        return None
    scope = claims.get("scope")
    # offline_access only authorises provider-managed refresh; it adds no MCP tools.
    if not isinstance(scope, str) or set(scope.split()) not in ({SCOPE}, {SCOPE, "offline_access"}):
        return None
    sub, issued, expiry = claims.get("sub"), claims.get("iat"), claims.get("exp")
    if not isinstance(sub, str) or not sub.strip() or len(sub) > 512:
        return None
    if type(issued) is not int or type(expiry) is not int:
        return None
    if not (0 < issued <= now < expiry <= issued + 600):
        return None
    if "nbf" in claims and (type(claims["nbf"]) is not int or claims["nbf"] > now):
        return None
    return sub, issued, expiry


def _audit(db, tenant_id, member_id, action, outcome):
    db.add(models.AuditEvent(tenant_id=tenant_id, actor_member_id=member_id,
        action=action, entity_type="mcp_phase1", entity_id=None,
        changes={"source": "mcp", "outcome": outcome}))


def resolve_identity(db, cfg, claims, now, *, return_member=False):
    valid = validate_claims(claims, cfg, now)
    if not valid:
        return None
    sub, issued, expiry = valid
    key = subject_key(cfg.issuer, sub)
    # Identity bootstrap only: resolve one pre-provisioned immutable binding before tenant scoping.
    rows = db.query(models.TenantSetting).filter_by(key=key).limit(2).all()
    if len(rows) != 1:
        return None
    row = rows[0]
    db.info["tenant_id"] = row.tenant_id
    try:
        grant = json.loads(row.value)
        if not isinstance(grant, dict):
            return None
    except (ValueError, TypeError):
        return None
    member = db.query(models.Member).filter_by(id=grant.get("member_id"), tenant_id=row.tenant_id).first()
    if not member or not member.user_id or member.user_id != grant.get("user_id"):
        return None
    tenant = db.query(models.Tenant).filter_by(id=row.tenant_id, status="active").first()
    user = db.query(models.User).filter_by(id=member.user_id, status="active").first()
    enabled = db.query(models.TenantSetting).filter_by(tenant_id=row.tenant_id, key=ENABLE_KEY).first()
    epoch = grant.get("not_before")
    workspace_epoch = setting(db, row.tenant_id, EPOCH_KEY)
    try:
        workspace_not_before = int(workspace_epoch.value) if workspace_epoch else 0
    except (ValueError, TypeError):
        return None
    # Reject ambiguous employee bindings (including historical operator mistakes).
    bindings = member_grants(db, row.tenant_id).get(member.id, [])
    allowed = bool(tenant and user and enabled and enabled.value == "true" and grant.get("enabled") is True
                   and len(bindings) == 1 and type(epoch) is int and issued >= max(epoch, workspace_not_before))
    _audit(db, row.tenant_id, member.id, "mcp_auth", "allowed" if allowed else "denied")
    db.commit()  # Audit failure fails closed; never changes operational data.
    if not allowed:
        return None
    # Internal-only identity context for the explicitly gated Phase 2 reader.
    # The public verification response remains exactly the Phase 1 contract.
    return member if return_member else {"authorized": True, "expires_at": expiry}


async def introspect(cfg, token):
    async with httpx.AsyncClient(timeout=5, follow_redirects=False, trust_env=False) as client:
        response = await client.post(cfg.introspection_url,
            auth=(cfg.introspection_client, cfg.introspection_secret),
            data={"token": token, "token_type_hint": "access_token"},
            headers={"Accept": "application/json"})
        if response.status_code != 200 or len(response.content) > 65536:
            return None
        return response.json()


def create_app(config=None, *, inspect_token=introspect, session_factory=SessionLocal, read_enabled=False, proposals_enabled=False):
    app = FastAPI(title="ClockBook MCP identity", docs_url=None, redoc_url=None, openapi_url=None, debug=False)

    def denied(status=401):
        return JSONResponse({"authorized": False}, status_code=status, headers={"Cache-Control": "no-store"})

    def resolve(claims):
        with session_factory() as db:
            return resolve_identity(db, config, claims, int(time.time()))

    @app.get("/health/ready")
    def ready():
        # Configuration only, no data or database details are disclosed.
        return JSONResponse({"status": "ready" if config else "disabled"}, status_code=200 if config else 503)

    @app.post("/internal/mcp/verify")
    async def verify(request: Request):
        if config is None:
            return denied(503)
        service = request.headers.get("X-MCP-Gateway", "")
        if not service.isascii() or not hmac.compare_digest(service, config.gateway_secret):
            return denied()
        auth = request.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return denied()
        token = auth[7:]
        if not token or len(token) > 8192 or not token.isascii() or any(c.isspace() for c in token):
            return denied()
        try:
            claims = await inspect_token(config, token)
            result = await run_in_threadpool(resolve, claims)
        except (httpx.HTTPError, ValueError, TypeError, SQLAlchemyError):
            return denied(503)
        if not result:
            return denied()
        return JSONResponse(result, headers={"Cache-Control": "no-store"})

    # The reader is not imported or registered unless explicitly enabled. No
    # change to the existing verify route or the ordinary ClockBook application.
    if config is not None and read_enabled:
        from mcp_phase2_api import register_reads
        register_reads(app, config, inspect_token, session_factory, resolve_identity)
        if proposals_enabled:
            from mcp_write_api import register_proposals
            register_proposals(app, config, inspect_token, session_factory, resolve_identity)
    return app


app = create_app(Config.from_env(), read_enabled=os.environ.get("CLOCKBOOK_MCP_PHASE2_ENABLED") == "true",
                 proposals_enabled=os.environ.get("CLOCKBOOK_MCP_PHASE34_ENABLED") == "true")
