"""Restricted operator CLI for staging. No public administration endpoints.
Execute only through authenticated deployment operator access. Never run from Claude.
"""
import argparse
import hashlib
import json
import time

from sqlalchemy import text

import models
from database import SessionLocal
from mcp_phase1_identity import ENABLE_KEY, subject_key, https_url


def change(db, tenant_id, action, issuer=None, subject=None, member_id=None):
    if db.info.get("tenant_id"):
        raise ValueError("Operator changes require a fresh session")
    if action in {"grant", "revoke"}:
        https_url(issuer)
        if not subject or len(subject) > 512:
            raise ValueError("Invalid subject")
        # Serialize the same subject across different workspace transactions on PostgreSQL.
        if db.bind.dialect.name == "postgresql":
            lock_id = int.from_bytes(hashlib.sha256(subject_key(issuer, subject).encode()).digest()[:8], "big", signed=True)
            db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": lock_id})
    tenant = db.query(models.Tenant).filter_by(id=tenant_id, status="active").with_for_update().first()
    if not tenant:
        raise ValueError("Workspace unavailable")
    if action in {"enable", "disable"}:
        key = ENABLE_KEY
        value = "true" if action == "enable" else "false"
    elif action in {"grant", "revoke"}:
        https_url(issuer)
        if not subject or len(subject) > 512:
            raise ValueError("Invalid subject")
        key = subject_key(issuer, subject)
        # Reject ambiguous bindings across workspaces. A principal can have one MCP workspace in Phase 1.
        rows = db.query(models.TenantSetting).filter_by(key=key).with_for_update().all()
        if any(r.tenant_id != tenant_id for r in rows):
            raise ValueError("Subject already bound to another workspace")
        if action == "grant":
            member = db.query(models.Member).filter_by(tenant_id=tenant_id, id=member_id).first()
            if not member or not member.user_id or not db.query(models.User).filter_by(id=member.user_id, status="active").first():
                raise ValueError("Employee unavailable")
            value = json.dumps({"member_id": member.id, "user_id": member.user_id,
                "enabled": True, "not_before": int(time.time()) + 1})
        else:
            if len(rows) != 1:
                raise ValueError("Binding unavailable")
            existing = json.loads(rows[0].value)
            member_id = existing.get("member_id")
            existing["enabled"] = False
            value = json.dumps(existing)
    else:
        raise ValueError("Unknown action")
    db.info["tenant_id"] = tenant_id
    row = db.query(models.TenantSetting).filter_by(tenant_id=tenant_id, key=key).with_for_update().first()
    if row:
        row.value = value
    else:
        db.add(models.TenantSetting(tenant_id=tenant_id, key=key, value=value))
    # Actor deliberately null: operator is authenticated by deployment platform, not impersonated.
    db.add(models.AuditEvent(tenant_id=tenant_id, actor_member_id=None,
        action="mcp_policy_" + action, entity_type="mcp_phase1", entity_id=member_id if action in {"grant", "revoke"} else None,
        changes={"source": "deployment_operator"}))
    db.commit()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["enable", "disable", "grant", "revoke"])
    p.add_argument("--tenant", required=True)
    p.add_argument("--issuer")
    p.add_argument("--subject")
    p.add_argument("--member")
    a = p.parse_args()
    with SessionLocal() as db:
        change(db, a.tenant, a.action, a.issuer, a.subject, a.member)
    print("MCP policy updated")


if __name__ == "__main__":
    main()
