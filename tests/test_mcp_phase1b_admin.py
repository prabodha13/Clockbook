import json
import time
import uuid
from dataclasses import replace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import models
import main
from database import SessionLocal
from mcp_phase1_admin import register
from mcp_phase1_grants import change
from mcp_phase1_identity import Config, resolve_identity, subject_key, SCOPE
from mcp_phase1_policy import ENABLE_KEY, EPOCH_KEY, grant_rows, revision, setting

CFG = Config('https://issuer.example', 'https://mcp.example/mcp', 'claude-client',
             'https://issuer.example/introspect', 'verifier-client', 'introspect-secret', 's' * 48)


def claims(subject, now, **extra):
    return dict(active=True, iss=CFG.issuer, client_id=CFG.oauth_client, token_type='Bearer',
                aud=[CFG.resource], scope=SCOPE, sub=subject, iat=now-1, exp=now+299) | extra


@pytest.fixture
def workspace(monkeypatch):
    monkeypatch.delenv('CLOCKBOOK_MCP_POLICY_ENABLE_ALLOWED', raising=False)
    suffix = uuid.uuid4().hex
    tenant, other = 't'+suffix, 'o'+suffix
    identities = {}
    with SessionLocal() as db:
        db.add_all([models.Tenant(id=t,name=t,slug=t,status='active') for t in (tenant,other)])
        db.commit()
        for key, role, t in [('owner','super_admin',tenant),('admin','admin',tenant),('employee','member',tenant),('outside','super_admin',other)]:
            user, member, token, sub = (key+x+suffix for x in ('u','m','s','sub'))
            db.add(models.User(id=user,email=user+'@example.test',status='active'))
            db.flush()
            db.add(models.Member(id=member,tenant_id=t,user_id=user,name=key,role=role))
            db.flush()
            db.add(models.Session(token=token,tenant_id=t,user_id=user,member_id=member,instance_id='browser'))
            identities[key] = dict(user=user,member=member,token=token,subject=sub)
        db.commit()
    app = FastAPI()
    register(app, main.get_current_member)
    with TestClient(app) as client:
        def call(role='owner', method='GET', body=None, workspace_id=tenant):
            headers={'Authorization':'Bearer '+identities[role]['token'],'X-ClockBook-Instance':'browser'}
            return client.request(method, '/api/integrations/mcp/policy/'+workspace_id, json=body, headers=headers)
        yield tenant, other, identities, call, client


def policy(call):
    r=call(); assert r.status_code==200, r.text
    assert r.headers['cache-control']=='no-store'
    return r.json()


def save(call, action, enabled, rev, member_id=None):
    return call(method='PUT',body=dict(action=action,enabled=enabled,expected_revision=rev,**({'member_id':member_id} if member_id else {})))


def test_initial_policy_and_access_controls(workspace):
    t,o,ids,call,c=workspace
    p=policy(call)
    assert not p['enabled'] and not p['can_enable'] and p['revision']==0
    assert {e['id'] for e in p['employees']}=={ids[k]['member'] for k in ('owner','admin','employee')}
    assert all(set(e)=={'id','name','authorized','identity_ready','can_revoke'} and not e['authorized'] for e in p['employees'])
    assert call(role='admin').status_code==403
    assert call(role='employee').status_code==403
    assert call(role='outside').status_code==403
    assert call(workspace_id=o).status_code==403
    assert c.get('/api/integrations/mcp/policy/'+t).status_code==401
    assert c.get('/api/integrations/mcp/policy/'+t,headers={'Authorization':'Bearer oauth-access-token'}).status_code==401
    assert save(call,'workspace',True,0).status_code==409
    assert save(call,'employee',True,0,ids['employee']['member']).status_code==409
    assert save(call,'employee',True,0,ids['outside']['member']).status_code==404
    with SessionLocal() as db:
        assert not grant_rows(db,t) and setting(db,t,ENABLE_KEY) is None


def test_bind_authorize_revoke_and_workspace_epoch(workspace,monkeypatch):
    t,o,ids,call,c=workspace
    employee=ids['employee']; sub=employee['subject']; member=employee['member']
    with SessionLocal() as db:
        sessions=db.query(models.Session).count(); tasks=db.query(models.TaskInstance).count(); login_count=db.query(models.LoginEvent).count()
        change(db,t,'bind',CFG.issuer,sub,member)
    p=policy(call); assert not p['enabled'] and p['revision']==1
    e=next(e for e in p['employees'] if e['id']==member)
    assert e['identity_ready'] and not e['authorized']
    assert sub not in json.dumps(p) and employee['user'] not in json.dumps(p)
    assert save(call,'employee',True,p['revision'],member).status_code==200
    assert save(call,'employee',False,p['revision'],member).status_code==409
    monkeypatch.setenv('CLOCKBOOK_MCP_POLICY_ENABLE_ALLOWED','true')
    assert save(call,'workspace',True,policy(call)['revision']).status_code==200
    now=int(time.time())+3
    with SessionLocal() as db:
        assert resolve_identity(db,CFG,claims(sub,now),now)=={'authorized':True,'expires_at':now+299}
    assert save(call,'employee',False,policy(call)['revision'],member).status_code==200
    with SessionLocal() as db:
        assert resolve_identity(db,CFG,claims(sub,now),now) is None
    # Issue an actually older access token; the new not_before prevents resurrection.
    monkeypatch.setattr('mcp_phase1_admin.time.time',lambda:now+5)
    assert save(call,'employee',True,policy(call)['revision'],member).status_code==200
    with SessionLocal() as db:
        assert resolve_identity(db,CFG,claims(sub,now),now) is None
    fresh=now+8
    with SessionLocal() as db:
        assert resolve_identity(db,CFG,claims(sub,fresh),fresh)
    assert save(call,'workspace',False,policy(call)['revision']).status_code==200
    with SessionLocal() as db:
        assert resolve_identity(db,CFG,claims(sub,fresh),fresh) is None
    monkeypatch.setattr('mcp_phase1_policy.time.time',lambda:fresh+5)
    assert save(call,'workspace',True,policy(call)['revision']).status_code==200
    with SessionLocal() as db:
        assert resolve_identity(db,CFG,claims(sub,fresh),fresh) is None
    with SessionLocal() as db:
        assert resolve_identity(db,CFG,claims(sub,fresh+8),fresh+8)
    with SessionLocal() as db:
        assert db.query(models.Session).count()==sessions and db.query(models.TaskInstance).count()==tasks and db.query(models.LoginEvent).count()==login_count
        assert db.query(models.Member).filter_by(id=member).one().role=='member'
        events=db.query(models.AuditEvent).filter_by(tenant_id=t,entity_type='mcp_phase1',actor_member_id=ids['owner']['member']).all()
        assert [x.action for x in events].count('mcp_policy_grant')==2
        assert any(x.action=='mcp_policy_revoke' for x in events)
        assert all(sub not in json.dumps(x.changes) for x in events)


def test_immutable_binding_and_one_subject_per_member(workspace):
    t,o,ids,call,c=workspace
    e=ids['employee']; other=ids['outside']; owner=ids['owner']
    with SessionLocal() as db: change(db,t,'bind',CFG.issuer,e['subject'],e['member'])
    for tenant, subject, member in [(t,e['subject'],owner['member']),(t,'different-'+e['subject'],e['member']),(o,e['subject'],other['member'])]:
        with SessionLocal() as db:
            with pytest.raises(ValueError): change(db,tenant,'bind',CFG.issuer,subject,member)
    with SessionLocal() as db:
        assert revision(db,t)==1
        assert not json.loads(grant_rows(db,t)[0].value)['enabled']


@pytest.mark.parametrize('payload',[
    {'action':'workspace','enabled':True,'expected_revision':0,'tenant_id':'forged'},
    {'action':'workspace','enabled':1,'expected_revision':0},
    {'action':'workspace','enabled':False,'expected_revision':True},
    {'action':'grant','enabled':False,'expected_revision':0},
    {'action':'workspace','enabled':False,'expected_revision':0,'subject':'forged'},
    {'action':'workspace','enabled':False,'expected_revision':0,'member_id':'forged'},
    {'action':'employee','enabled':False,'expected_revision':0},
])
def test_reject_ambiguous_or_extra_parameters(workspace,payload):
    t,o,ids,call,c=workspace
    assert call(method='PUT',body=payload).status_code==422


def test_inactive_identity_and_demoted_owner(workspace):
    t,o,ids,call,c=workspace
    with SessionLocal() as db:
        change(db,t,'bind',CFG.issuer,ids['employee']['subject'],ids['employee']['member'])
    with SessionLocal() as db:
        db.get(models.User,ids['employee']['user']).status='inactive'; db.commit()
    assert save(call,'employee',True,policy(call)['revision'],ids['employee']['member']).status_code==409
    with SessionLocal() as db:
        db.get(models.Member,ids['owner']['member']).role='admin'; db.commit()
    assert call().status_code==403
    assert save(call,'workspace',False,1).status_code==403
