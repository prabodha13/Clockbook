"""Browser-only MCP access management, not an MCP tool or resource."""
import json
import os
import time
from typing import Literal

from fastapi import Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt

import models
from database import get_db
from mcp_phase1_policy import (ENABLE_KEY, lock_workspace, revision, bump_revision,
    setting, member_grants, set_workspace_enabled, policy_audit, write_allowed)
import mcp_enrollment as enrollment

MANAGE_MCP = "manage_mcp_access"


class PolicyChange(BaseModel):
    model_config = ConfigDict(extra='forbid')
    action: Literal['workspace', 'employee', 'invite', 'write']
    enabled: StrictBool
    expected_revision: StrictInt = Field(ge=0)
    member_id: str | None = Field(default=None, max_length=128)


def enable_allowed():
    # The operator sets this after staging verification; independent of the gateway kill switch.
    return os.environ.get('CLOCKBOOK_MCP_POLICY_ENABLE_ALLOWED') == 'true'


def manager(member):
    permissions = getattr(member,'additional_permissions',None)
    return member.role=='super_admin' or (member.role=='admin' and isinstance(permissions,list) and MANAGE_MCP in permissions)


def workspace_manager(actor, *, demo_admin=False):
    # A Super Admin's demo mode is a restricted view of their real account.
    # The optional request flag can only narrow privileges, never expand them.
    return actor.role=='super_admin' and not demo_admin


def target_allowed(actor,target, *, demo_admin=False):
    return bool(target and target.tenant_id==actor.tenant_id and
        (workspace_manager(actor,demo_admin=demo_admin) or (target.role!='super_admin' and target.id!=actor.id and
                                      (not actor.pod_id or target.pod_id==actor.pod_id))))


def require_manager(db, member, workspace_id, *, lock=False):
    # Never trust the caller-supplied workspace; ordinary session auth already scopes the DB.
    if (not member or member.tenant_id != workspace_id or db.info.get('tenant_id') != workspace_id
            or member.role not in ('admin','super_admin')):
        raise HTTPException(403, 'MCP settings unavailable')
    expected_user_id = member.user_id
    tenant = lock_workspace(db, workspace_id) if lock else db.query(models.Tenant).filter_by(id=workspace_id, status='active').first()
    q=db.query(models.Member).filter_by(tenant_id=workspace_id,id=member.id).populate_existing()
    if lock:q=q.with_for_update()
    actual=q.first()
    if not tenant or not actual or not manager(actual) or not actual.user_id or actual.user_id != expected_user_id:
        raise HTTPException(403, 'MCP settings unavailable')
    if not db.query(models.User).filter_by(id=actual.user_id, status='active').first():
        raise HTTPException(403, 'MCP settings unavailable')
    try:
        enrollment.session_binding(db,actual,lock=lock)
    except HTTPException:
        raise HTTPException(403,'MCP settings unavailable') from None
    return actual


def view(db, member, workspace_id, *, demo_admin=False):
    # Lock the workspace so a settings snapshot and its revision are consistent.
    actor=require_manager(db, member, workspace_id, lock=True)
    manage_workspace=workspace_manager(actor,demo_admin=demo_admin)
    grants = member_grants(db, workspace_id)
    rows = db.query(models.Member, models.User.status).outerjoin(
        models.User, models.User.id == models.Member.user_id).filter(models.Member.tenant_id == workspace_id).order_by(models.Member.name, models.Member.id).all()
    employees = []
    for target, status in rows:
        if not target_allowed(actor,target,demo_admin=demo_admin):continue
        bindings = grants.get(target.id, [])
        eligible = bool(target.user_id and status == 'active' and len(bindings)==1 and bindings[0][1]['user_id']==target.user_id)
        authorized=bool(eligible and bindings[0][1].get('enabled') is True)
        employees.append({'id':target.id,'name':target.name,'identity_ready':eligible,
                          'authorized':authorized,'can_revoke':any(data.get('enabled') is True for _,data in bindings),
                          'write_allowed':bool(authorized and write_allowed(target,bindings[0][1])),
                          'invited':bool(enrollment.invitation(db,target) and not bindings),
                          'can_invite':bool(target.user_id and status=='active' and not bindings and enrollment.config())})
    row = setting(db, workspace_id, ENABLE_KEY)
    return {'enabled':bool(row and row.value=='true'),'can_enable':enable_allowed() and manage_workspace,
            'can_manage_workspace':manage_workspace,'enrollment_available':bool(enrollment.config()),
            'revision':revision(db,workspace_id),'employees':employees}


def update(db, member, workspace_id, payload, *, demo_admin=False):
    actor = require_manager(db, member, workspace_id, lock=True)
    if revision(db, workspace_id) != payload.expected_revision:
        raise HTTPException(409, 'Settings changed. Reload and try again.')
    if payload.action == 'workspace':
        if not workspace_manager(actor,demo_admin=demo_admin):raise HTTPException(403,'Workspace MCP policy requires Super Admin access')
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
        target = db.query(models.Member).filter_by(tenant_id=workspace_id, id=payload.member_id).populate_existing().with_for_update().first()
        if not target_allowed(actor,target,demo_admin=demo_admin):
            raise HTTPException(404, 'Employee unavailable')
        bindings = member_grants(db, workspace_id).get(target.id, [])
        eligible=bool(len(bindings)==1 and target.user_id and bindings[0][1]['user_id']==target.user_id and
                      db.query(models.User).filter_by(id=target.user_id,status='active').first())
        if payload.action=='invite':
            if payload.enabled:
                if (not enrollment.config() or bindings or not target.user_id or
                    not db.query(models.User).filter_by(id=target.user_id,status='active').first()):
                    raise HTTPException(409,'Employee identity cannot be invited')
            elif bindings:
                raise HTTPException(409,'Identity is already linked; revoke access instead')
            enrollment.invite_employee(db,target,payload.enabled)
            changed=True
            action='invite' if payload.enabled else 'cancel_invite'
        elif payload.action=='write':
            if not eligible or bindings[0][1].get('enabled') is not True:
                raise HTTPException(409,'Authorise this employee first')
            row,data=bindings[0]
            changed=data.get('write_enabled') is not payload.enabled
            data['write_enabled']=payload.enabled
            if changed:
                row.value=json.dumps(data,separators=(',',':'))
            action='enable_proposals' if payload.enabled else 'disable_proposals'
        else:
            if not bindings:raise HTTPException(409,'Employee identity is not provisioned')
            if payload.enabled and not eligible:raise HTTPException(409,'Employee identity requires operator review')
            changed=False
            for row,data in bindings:
                if (data.get('enabled') is True)!=payload.enabled:
                    data['enabled']=payload.enabled
                    if not payload.enabled:data['write_enabled']=False
                    data['not_before']=int(time.time())+1
                    row.value=json.dumps(data,separators=(',',':'))
                    changed=True
            action='grant' if payload.enabled else 'revoke'
    if changed:
        bump_revision(db, workspace_id)
        policy_audit(db, workspace_id, actor.id, action, target.id if target else None,
                     source='clockbook_settings_demo_admin' if demo_admin and actor.role=='super_admin' else 'clockbook_settings')
    db.commit()
    return view(db, actor, workspace_id,demo_admin=demo_admin)


def register(app, get_current_member):
    @app.get('/api/integrations/mcp/policy/{workspace_id}', include_in_schema=False)
    def get_policy(workspace_id: str, response: Response, member=Depends(get_current_member), db=Depends(get_db), demo_admin: bool=False):
        response.headers['Cache-Control'] = 'no-store'
        return view(db, member, workspace_id,demo_admin=demo_admin)

    @app.put('/api/integrations/mcp/policy/{workspace_id}', include_in_schema=False)
    def set_policy(workspace_id: str, payload: PolicyChange, response: Response, member=Depends(get_current_member), db=Depends(get_db), demo_admin: bool=False):
        response.headers['Cache-Control'] = 'no-store'
        return update(db, member, workspace_id, payload,demo_admin=demo_admin)
