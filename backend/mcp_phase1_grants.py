"""Deployment-operator-only immutable OAuth identity provisioning.

Verify the provider's immutable issuer/subject against the actual employee before
binding. Use 'bind' (disabled) for Phase 1B; browser settings grant/revoke access.
The original grant command remains available for controlled staging only.
"""
import argparse
import hashlib
import json
import time
from sqlalchemy import text

import models
from database import SessionLocal
from mcp_phase1_identity import subject_key, https_url
from mcp_phase1_policy import (lock_workspace, set_workspace_enabled, bump_revision,
    policy_audit, member_grants, decode_grant)


def change(db, tenant_id, action, issuer=None, subject=None, member_id=None):
    if db.info.get('tenant_id'):
        raise ValueError('Operator changes require a fresh session')
    if action in {'bind', 'grant', 'revoke'}:
        https_url(issuer)
        if not isinstance(subject, str) or not subject.strip() or len(subject) > 512:
            raise ValueError('Invalid subject')
        # Same-subject lock across tenants; tenant lock below serializes admin operations.
        if db.bind.dialect.name == 'postgresql':
            lock_id = int.from_bytes(hashlib.sha256(subject_key(issuer, subject).encode()).digest()[:8], 'big', signed=True)
            db.execute(text('SELECT pg_advisory_xact_lock(:key)'), {'key': lock_id})
    if not lock_workspace(db, tenant_id):
        raise ValueError('Workspace unavailable')
    if action in {'enable', 'disable'}:
        db.info['tenant_id'] = tenant_id
        changed = set_workspace_enabled(db, tenant_id, action == 'enable')
        if not changed:
            db.rollback()
            return
    elif action in {'bind', 'grant', 'revoke'}:
        key = subject_key(issuer, subject)
        rows = db.query(models.TenantSetting).filter_by(key=key).with_for_update().all()
        if any(r.tenant_id != tenant_id for r in rows) or len(rows) > 1:
            raise ValueError('Subject already bound to another workspace')
        row = rows[0] if rows else None
        existing = decode_grant(row) if row else None
        if row and not existing:
            raise ValueError('Invalid existing binding; operator review required')
        if action in {'bind', 'grant'}:
            member = db.query(models.Member).filter_by(tenant_id=tenant_id, id=member_id).first()
            if not member or not member.user_id or not db.query(models.User).filter_by(id=member.user_id, status='active').first():
                raise ValueError('Employee unavailable')
            if existing and (existing['member_id'] != member.id or existing['user_id'] != member.user_id):
                raise ValueError('Existing identity binding cannot be reassigned')
            other = [(r, d) for r, d in member_grants(db, tenant_id).get(member.id, []) if r.key != key]
            if other:
                raise ValueError('Employee already has a binding; operator review required')
            # Binding must not silently activate or revoke an existing grant.
            if action == 'bind' and existing:
                db.rollback()
                return
            value = {'member_id': member.id, 'user_id': member.user_id,
                'enabled': action == 'grant', 'not_before': int(time.time()) + 1}
        else:
            if not existing:
                raise ValueError('Binding unavailable')
            member_id = existing['member_id']
            value = dict(existing, enabled=False, not_before=int(time.time()) + 1)
        db.info['tenant_id'] = tenant_id
        if row:
            row.value = json.dumps(value, separators=(',', ':'))
        else:
            db.add(models.TenantSetting(tenant_id=tenant_id, key=key, value=json.dumps(value, separators=(',', ':'))))
    else:
        raise ValueError('Unknown action')
    bump_revision(db, tenant_id)
    policy_audit(db, tenant_id, None, action, member_id if action in {'bind', 'grant', 'revoke'} else None, 'deployment_operator')
    db.commit()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('action', choices=['enable', 'disable', 'bind', 'grant', 'revoke'])
    p.add_argument('--tenant', required=True)
    p.add_argument('--issuer')
    p.add_argument('--subject')
    p.add_argument('--member')
    a = p.parse_args()
    with SessionLocal() as db:
        change(db, a.tenant, a.action, a.issuer, a.subject, a.member)
    print('MCP policy updated')


if __name__ == '__main__':
    main()
