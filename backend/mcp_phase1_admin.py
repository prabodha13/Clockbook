"""Browser-only Super Admin access management, not an MCP tool or resource."""
import json
import os
import time
from typing import Literal

from fastapi import Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt

import models
from database import get_db
from mcp_phase1_policy import (ENABLE_KEY, lock_workspace, revision, bump_revision,
    setting, member_grants, set_workspace_enabled, policy_audit)


class PolicyChange(BaseModel):
    model_config = ConfigDict(extra='forbid')
    action: Literal['workspace', 'employee']
    enabled: StrictBool
    expected_revision: StrictInt = Field(ge=0)
    member_id: str | None = Field(default=None, max_length=128)


def enable_allowed():
    # The operator sets this after staging verification; independent of the gateway kill switch.
    return os.environ.get('CLOCKBOOK_MCP_POLICY_ENABLE_ALLOWED') == 'true'


def require_manager(db, member, workspace_id, *, lock=False):
    # Never trust the caller-supplied workspace; ordinary session auth already scopes the DB.
    if (not member or member.tenant_id != workspace_id or db.info.get('tenant_id') != workspace_id
            or member.role != 'super_admin'):
        raise HTTPException(403, 'MCP settings unavailable')
    expected_user_id = member.user_id
    tenant = lock_workspace(db, workspace_id) if lock else db.query(models.Tenant).filter_by(id=workspace_id, status='active').first()
    actual = db.query(models.Member).filter_by(tenant_id=workspace_id, id=member.id).populate_existing().first()
    if not tenant or not actual or actual.role != 'super_admin' or not actual.user_id or actual.user_id != expected_user_id:
        raise HTTPException(403, 'MCP settings unavailable')
    if not db.query(models.User).filter_by(id=actual.user_id, status='active').first():
        raise HTTPException(403, 'MCP settings unavailable')
    return actual


def view(db, member, workspace_id):
    # Lock the workspace so a settings snapshot and its revision are consistent.
    require_manager(db, member, workspace_id, lock=True)
    grants = member_grants(db, workspace_id)
    rows = db.query(models.Member.id, models.Member.name, models.Member.user_id, models.User.status).outerjoin(
        models.User, models.User.id == models.Member.user_id).filter(models.Member.tenant_id == workspace_id).order_by(models.Member.name, models.Member.id).all()
    employees = []
    for member_id, name, user_id, status in rows:
        bindings = grants.get(member_id, [])
        eligible = bool(user_id and status == 'active' and len(bindings) == 1 and bindings[0][1]['user_id'] == user_id)
        employees.append({'id': member_id, 'name': name, 'identity_ready': eligible,
                          'authorized': bool(eligible and bindings[0][1].get('enabled') is True),
                          'can_revoke': any(data.get('enabled') is True for _, data in bindings)})
    row = setting(db, workspace_id, ENABLE_KEY)
    return {'enabled': bool(row and row.value == 'true'), 'can_enable': enable_allowed(),
            'revision': revision(db, workspace_id), 'employees': employees}


def update(db, member, workspace_id, payload):
    actor = require_manager(db, member, workspace_id, lock=True)
    if revision(db, workspace_id) != payload.expected_revision:
        raise HTTPException(409, 'Settings changed. Reload and try again.')
    if payload.action == 'workspace':
        if payload.member_id is not None:
            raise HTTPException(422, 'Unexpected employee selection')
        if payload.enabled and not enable_allowed():
            raise HTTPException(409, 'MCP deployment approval is not configured')
        changed = set_workspace_enabled(db, workspace_id, payload.enabled)
        target = None
        action = 'enable' if payload.enabled else 'disable'
    else:
        if not payload.member_id:
            raise HTTPException(422, 'Employee selection required')
        target = db.query(models.Member).filter_by(tenant_id=workspace_id, id=payload.member_id).first()
        if not target:
            raise HTTPException(404, 'Employee unavailable')
        bindings = member_grants(db, workspace_id).get(target.id, [])
        if not bindings:
            raise HTTPException(409, 'Employee identity is not provisioned')
        if payload.enabled:
            if (len(bindings) != 1 or not target.user_id or bindings[0][1]['user_id'] != target.user_id
                    or not db.query(models.User).filter_by(id=target.user_id, status='active').first()):
                raise HTTPException(409, 'Employee identity requires operator review')
        changed = False
        for row, data in bindings:
            if (data.get('enabled') is True) != payload.enabled:
                data['enabled'] = payload.enabled
                data['not_before'] = int(time.time()) + 1
                row.value = json.dumps(data, separators=(',', ':'))
                changed = True
        action = 'grant' if payload.enabled else 'revoke'
    if changed:
        bump_revision(db, workspace_id)
        policy_audit(db, workspace_id, actor.id, action, target.id if target else None)
    db.commit()
    return view(db, actor, workspace_id)


def register(app, get_current_member):
    @app.get('/api/integrations/mcp/policy/{workspace_id}', include_in_schema=False)
    def get_policy(workspace_id: str, response: Response, member=Depends(get_current_member), db=Depends(get_db)):
        response.headers['Cache-Control'] = 'no-store'
        return view(db, member, workspace_id)

    @app.put('/api/integrations/mcp/policy/{workspace_id}', include_in_schema=False)
    def set_policy(workspace_id: str, payload: PolicyChange, response: Response, member=Depends(get_current_member), db=Depends(get_db)):
        response.headers['Cache-Control'] = 'no-store'
        return update(db, member, workspace_id, payload)
