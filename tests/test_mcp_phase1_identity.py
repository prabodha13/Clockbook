import json
import time
import uuid
from dataclasses import replace

import httpx
import pytest
from fastapi.testclient import TestClient

import models
from database import SessionLocal
from mcp_phase1_identity import Config, SCOPE, ENABLE_KEY, create_app, resolve_identity, subject_key, validate_claims
from mcp_phase1_grants import change

CFG = Config('https://issuer.example', 'https://mcp.example/mcp', 'claude-client',
             'https://issuer.example/introspect', 'verifier-client', 'introspect-secret', 's' * 48)


def claims(now, sub='subject-1'):
    return dict(active=True, iss=CFG.issuer, client_id=CFG.oauth_client, token_type='Bearer',
                aud=[CFG.resource], scope=SCOPE, sub=sub, iat=now-1, exp=now+299)


@pytest.fixture
def identity():
    suffix = uuid.uuid4().hex
    tenant, user, member, subject = ('tenant_'+suffix, 'user_'+suffix, 'member_'+suffix, 'subject_'+suffix)
    with SessionLocal() as db:
        db.add(models.Tenant(id=tenant, name='MCP test', slug=suffix, status='active'))
        db.add(models.User(id=user, email=suffix+'@example.test', status='active'))
        db.commit()
        db.add(models.Member(id=member, tenant_id=tenant, user_id=user, name='MCP user', role='super_admin'))
        db.commit()
        change(db, tenant, 'enable')
    with SessionLocal() as db:
        change(db, tenant, 'grant', CFG.issuer, subject, member)
    now = int(time.time())+2
    return tenant, user, member, subject, now


@pytest.mark.parametrize('patch', [
    {'active':False}, {'active':1}, {'iss':'https://other.example'}, {'client_id':'other'},
    {'aud':'https://other.example/mcp'}, {'aud':[CFG.resource,'https://other.example']},
    {'scope':'admin'}, {'scope':SCOPE+' admin'}, {'sub':''}, {'sub':12}, {'iat':True},
    {'token_type':'Refresh'}, {'token_type':None}, {'exp':1}, {'nbf':9999999999}, {'nbf':None},
])
def test_claim_rejection(patch):
    now=1800000000
    c=claims(now); c.update(patch)
    assert validate_claims(c,CFG,now) is None


def test_expiry_and_future_issue():
    now=1800000000
    assert validate_claims(claims(now), CFG, now)
    for update in ({'exp':now}, {'iat':now+1}, {'exp':now+600}, {'iat':now-900}, {'iat':None}):
        c=claims(now); c.update(update)
        assert validate_claims(c,CFG,now) is None


def test_allowed_super_admin_is_not_exposed_and_no_session_created(identity):
    tenant,user,member,subject,now=identity
    with SessionLocal() as db:
        session_count=db.query(models.Session).count()
        tasks=db.query(models.TaskInstance).count()
    with SessionLocal() as db:
        assert resolve_identity(db,CFG,claims(now,subject),now)=={'authorized':True,'expires_at':now+299}
    with SessionLocal() as db:
        assert db.query(models.Session).count()==session_count
        assert db.query(models.TaskInstance).count()==tasks
        event=db.query(models.AuditEvent).filter_by(tenant_id=tenant, actor_member_id=member, action='mcp_auth').one()
        assert event.changes=={'source':'mcp','outcome':'allowed'}


@pytest.mark.parametrize('action',['disable','revoke','inactive_user','inactive_tenant','wrong_member','ambiguous','old_token'])
def test_live_access_denial(identity,action):
    tenant,user,member,subject,now=identity
    with SessionLocal() as db:
        if action=='disable': change(db,tenant,'disable')
        elif action=='revoke': change(db,tenant,'revoke',CFG.issuer,subject)
        elif action=='inactive_user': db.get(models.User,user).status='inactive'; db.commit()
        elif action=='inactive_tenant': db.get(models.Tenant,tenant).status='inactive'; db.commit()
        elif action=='wrong_member':
            row=db.query(models.TenantSetting).filter_by(tenant_id=tenant,key=subject_key(CFG.issuer,subject)).one()
            d=json.loads(row.value); d['user_id']='other'; row.value=json.dumps(d); db.commit()
        elif action=='ambiguous':
            other='other_'+uuid.uuid4().hex
            db.add(models.Tenant(id=other,name='Other',slug=other,status='active'));db.commit()
            db.add(models.TenantSetting(tenant_id=other,key=subject_key(CFG.issuer,subject),value='{}'));db.commit()
    c=claims(now,subject)
    if action=='old_token': c['iat']=now-60
    with SessionLocal() as db:
        assert resolve_identity(db,CFG,c,now) is None


def test_unbound_subject_and_cross_tenant_grant(identity):
    tenant,user,member,subject,now=identity
    with SessionLocal() as db:
        assert resolve_identity(db,CFG,claims(now,'unknown'),now) is None
    with SessionLocal() as db:
        other='other_'+uuid.uuid4().hex
        db.add(models.Tenant(id=other,name='Other',slug=other,status='active'));db.commit()
        with pytest.raises(ValueError): change(db,other,'grant',CFG.issuer,subject,member)
        db.rollback()
        with pytest.raises(ValueError): change(db,other,'grant',CFG.issuer,'newsubject',member)


def test_http_guards_and_outage():
    calls=[]
    async def inspect_token(cfg,token):
        calls.append(token)
        raise httpx.ConnectError('private diagnostic')
    with TestClient(create_app(None,inspect_token=inspect_token)) as c:
        assert c.post('/internal/mcp/verify').status_code==503
    with TestClient(create_app(CFG,inspect_token=inspect_token)) as c:
        assert c.post('/internal/mcp/verify',headers={'Authorization':'Bearer token'}).status_code==401
        assert c.post('/internal/mcp/verify',headers={'X-MCP-Gateway':CFG.gateway_secret}).status_code==401
        assert not calls
        r=c.post('/internal/mcp/verify',headers={'X-MCP-Gateway':CFG.gateway_secret,'Authorization':'Bearer token'})
        assert r.status_code==503 and r.json()=={'authorized':False}
        assert 'private diagnostic' not in r.text
        assert c.get('/openapi.json').status_code==404
        assert c.get('/docs').status_code==404
        assert c.post('/api/tasks').status_code==404


def test_http_success_and_revocation(identity,monkeypatch):
    tenant,user,member,subject,now=identity
    monkeypatch.setattr('mcp_phase1_identity.time.time',lambda:now)
    async def inspect_token(cfg,token): return claims(now,subject)
    headers={'X-MCP-Gateway':CFG.gateway_secret,'Authorization':'Bearer access-token'}
    with TestClient(create_app(CFG,inspect_token=inspect_token)) as c:
        r=c.post('/internal/mcp/verify',headers=headers)
        assert r.status_code==200 and r.json()=={'authorized':True,'expires_at':now+299}
        assert r.headers['cache-control']=='no-store'
        with SessionLocal() as db: change(db,tenant,'revoke',CFG.issuer,subject)
        assert c.post('/internal/mcp/verify',headers=headers).status_code==401


def test_disabled_by_default(monkeypatch):
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE1_ENABLED',raising=False)
    assert Config.from_env() is None
    monkeypatch.setenv('CLOCKBOOK_MCP_PHASE1_ENABLED','true')
    with pytest.raises(ValueError): Config.from_env()


@pytest.mark.parametrize('audience,allowed',[
    ([CFG.resource,CFG.introspection_client],True),
    ([CFG.introspection_client,CFG.resource],True),
    ([CFG.resource],False),
    (CFG.resource,False),
    ([CFG.introspection_client],False),
    ([CFG.resource,CFG.introspection_client,'account'],False),
    ([CFG.resource,CFG.resource],False),
    ([CFG.resource,CFG.introspection_client,CFG.introspection_client],False),
    ([CFG.resource,{'bad':'audience'}],False),
    (None,False),
])
def test_dedicated_introspection_audience_is_exact(audience,allowed):
    cfg=replace(CFG,require_introspection_audience=True)
    now=1800000000
    c=claims(now)|{'aud':audience}
    assert bool(validate_claims(c,cfg,now)) is allowed
    if allowed:
        assert validate_claims(c,CFG,now) is None
        for patch in ({'scope':SCOPE+' admin'},{'client_id':'other'},{'active':False},{'iss':'https://other.example'}):
            assert validate_claims(c|patch,cfg,now) is None


def test_introspection_audience_config_is_explicit_and_distinct(monkeypatch):
    for key,value in {
        'PHASE1_ENABLED':'true','ISSUER':CFG.issuer,'RESOURCE':CFG.resource,
        'OAUTH_CLIENT':CFG.oauth_client,'INTROSPECTION_URL':CFG.introspection_url,
        'INTROSPECTION_CLIENT':CFG.introspection_client,'INTROSPECTION_SECRET':CFG.introspection_secret,
        'GATEWAY_SECRET':CFG.gateway_secret
    }.items():monkeypatch.setenv('CLOCKBOOK_MCP_'+key,value)
    monkeypatch.setenv('DATABASE_URL','postgresql://test-db/isolated')
    monkeypatch.delenv('CLOCKBOOK_MCP_REQUIRE_INTROSPECTION_AUDIENCE',raising=False)
    assert Config.from_env().require_introspection_audience is False
    monkeypatch.setenv('CLOCKBOOK_MCP_REQUIRE_INTROSPECTION_AUDIENCE','true')
    assert Config.from_env().require_introspection_audience is True
    monkeypatch.setenv('CLOCKBOOK_MCP_INTROSPECTION_CLIENT',CFG.oauth_client)
    with pytest.raises(ValueError):Config.from_env()
    monkeypatch.setenv('CLOCKBOOK_MCP_INTROSPECTION_CLIENT',CFG.resource)
    with pytest.raises(ValueError):Config.from_env()
    monkeypatch.setenv('CLOCKBOOK_MCP_INTROSPECTION_CLIENT',CFG.introspection_client)
    monkeypatch.setenv('CLOCKBOOK_MCP_REQUIRE_INTROSPECTION_AUDIENCE','True')
    with pytest.raises(ValueError):Config.from_env()
