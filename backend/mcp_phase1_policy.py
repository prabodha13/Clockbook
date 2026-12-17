"""MCP-only workspace policy. No imports of the operational application.

All mutations lock the workspace row first. OAuth subject provisioning is restricted
 to the deployment operator; browser administrators can only activate existing bindings.
"""
import json
import os
import time
from collections import defaultdict

import models

ENABLE_KEY = 'mcp_phase1_enabled'
GRANT_PREFIX = 'mcp_phase1_grant_'
EPOCH_KEY = 'mcp_phase1_workspace_not_before'
REVISION_KEY = 'mcp_phase1_policy_revision'


def setting(db, tenant_id, key):
    return db.query(models.TenantSetting).filter_by(tenant_id=tenant_id, key=key).populate_existing().first()


def write_setting(db, tenant_id, key, value):
    row = setting(db, tenant_id, key)
    if row is None:
        row = models.TenantSetting(tenant_id=tenant_id, key=key, value=value)
        db.add(row)
    else:
        row.value = value
    return row


def lock_workspace(db, tenant_id):
    return db.query(models.Tenant).filter_by(id=tenant_id, status='active').with_for_update().populate_existing().first()


def revision(db, tenant_id):
    row = setting(db, tenant_id, REVISION_KEY)
    return int(row.value) if row else 0


def bump_revision(db, tenant_id):
    write_setting(db, tenant_id, REVISION_KEY, str(revision(db, tenant_id) + 1))


def grant_rows(db, tenant_id):
    # The scope is explicit even for operator sessions.
    return db.query(models.TenantSetting).filter(
        models.TenantSetting.tenant_id == tenant_id,
        models.TenantSetting.key.startswith(GRANT_PREFIX, autoescape=True),
    ).populate_existing().all()


def decode_grant(row):
    try:
        value = json.loads(row.value)
        if not isinstance(value, dict) or not isinstance(value.get('member_id'), str) or not isinstance(value.get('user_id'), str):
            return None
        return value
    except (ValueError, TypeError):
        return None


def member_grants(db, tenant_id):
    out = defaultdict(list)
    for row in grant_rows(db, tenant_id):
        data = decode_grant(row)
        if data:
            out[data['member_id']].append((row, data))
    return out


def set_workspace_enabled(db, tenant_id, enabled):
    row = setting(db, tenant_id, ENABLE_KEY)
    old = bool(row and row.value == 'true')
    if old != enabled:
        write_setting(db, tenant_id, ENABLE_KEY, 'true' if enabled else 'false')
        # Existing access tokens cannot become usable again after a disable/enable cycle.
        write_setting(db, tenant_id, EPOCH_KEY, str(int(time.time()) + 1))
    return old != enabled


def policy_audit(db, tenant_id, actor_id, action, member_id=None, source='clockbook_settings'):
    db.add(models.AuditEvent(tenant_id=tenant_id, actor_member_id=actor_id,
        action='mcp_policy_' + action, entity_type='mcp_phase1', entity_id=member_id,
        changes={'source': source}))


def write_allowed(member, data):
    """An explicit browser policy overrides the legacy operator allowlist.
    An absent flag preserves existing deployments until individually managed."""
    if type(data.get('write_enabled')) is bool:
        return data['write_enabled']
    allowed={x.strip() for x in os.getenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST','').split(',') if x.strip()}
    return f'{member.tenant_id}:{member.id}' in allowed
