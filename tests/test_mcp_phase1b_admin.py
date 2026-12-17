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
import mcp_enrollment as enrollment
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
    enrollment.register(app, main.get_current_member, main._enforce_rate_limit)
    with TestClient(app) as client:
        def call(role='owner', method='GET', body=None, workspace_id=tenant, demo_admin=False):
            headers={'Authorization':'Bearer '+identities[role]['token'],'X-ClockBook-Instance':'browser'}
            return client.request(method, '/api/integrations/mcp/policy/'+workspace_id, json=body, headers=headers, params={'demo_admin':str(demo_admin).lower()})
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
    assert all(set(e)=={'id','name','authorized','identity_ready','can_revoke','write_allowed','invited','can_invite'} and not e['authorized'] for e in p['employees'])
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


def configure_enrollment(monkeypatch):
    monkeypatch.setenv('CLOCKBOOK_MCP_ENROLLMENT_ENABLED','true')
    monkeypatch.setenv('CLOCKBOOK_MCP_ISSUER',CFG.issuer)
    monkeypatch.setenv('CLOCKBOOK_MCP_ENROLLMENT_CLIENT','clockbook-enrollment')
    monkeypatch.setenv('CLOCKBOOK_MCP_ENROLLMENT_REDIRECT_URI','https://clockbook.example/mcp-link/callback')


def enrollment_call(client,identity,path,body=None,instance='browser'):
    return client.request('GET' if path=='' else 'POST','/api/integrations/mcp/enrollment'+path,
        headers={'Authorization':'Bearer '+identity['token'],'X-ClockBook-Instance':instance},json=body)


def test_browser_enrollment_and_delegated_permission(workspace,monkeypatch):
    from urllib.parse import parse_qs,urlsplit
    t,o,ids,call,c=workspace
    configure_enrollment(monkeypatch)
    monkeypatch.setenv('CLOCKBOOK_MCP_POLICY_ENABLE_ALLOWED','true')
    employee=ids['employee']
    assert enrollment_call(c,employee,'').json()=={'available':False}
    assert enrollment_call(c,employee,'/start').status_code==409
    assert call(role='admin').status_code==403
    with SessionLocal() as db:
        db.get(models.Member,ids['admin']['member']).additional_permissions=['manage_mcp_access'];db.commit()
    delegated=call(role='admin').json()
    assert [e['id'] for e in delegated['employees']]==[employee['member']]
    assert not delegated['can_manage_workspace']
    def as_admin(action,enabled,member=employee['member']):
        current=call(role='admin').json()
        return call(role='admin',method='PUT',body=dict(action=action,enabled=enabled,expected_revision=current['revision'],member_id=member))
    assert as_admin('workspace',True,None).status_code==403
    assert as_admin('invite',True,ids['owner']['member']).status_code==404
    assert as_admin('invite',True,ids['admin']['member']).status_code==404
    assert as_admin('invite',True,ids['outside']['member']).status_code==404
    assert as_admin('invite',True).status_code==200
    status=enrollment_call(c,employee,'').json()
    assert status['available'] is True and len(status['invitation_ref'])==64
    assert status==enrollment_call(c,employee,'').json()
    started=enrollment_call(c,employee,'/start')
    assert started.status_code==200, started.text
    url=urlsplit(started.json()['url']);q=parse_qs(url.query)
    assert url.scheme=='https' and q['code_challenge_method']==['S256'] and q['nonce'] and q['state']
    # Nobody else can use the employee's attempt.
    payload={'state':q['state'][0],'code':'code-from-provider'}
    assert enrollment_call(c,ids['admin'],'/complete',payload).status_code==409
    bad_state=enrollment_call(c,employee,'/complete',dict(payload,state='x'*32))
    assert bad_state.status_code==409 and '[MCP-LINK-STATE]' in bad_state.json()['detail']
    assert 'x'*32 not in bad_state.text and 'code-from-provider' not in bad_state.text
    monkeypatch.setattr(enrollment,'exchange',lambda cfg,code,data:employee['subject'])
    assert enrollment_call(c,employee,'/complete',payload).json()=={'linked':True}
    assert enrollment_call(c,employee,'/complete',payload).status_code==409
    assert enrollment_call(c,employee,'').json()=={'available':False}
    p=policy(call)
    row=next(e for e in p['employees'] if e['id']==employee['member'])
    assert row['identity_ready'] and not row['authorized'] and not row['write_allowed']
    assert as_admin('write',True).status_code==409
    assert as_admin('employee',True).status_code==200
    assert as_admin('write',True).status_code==200
    from mcp_phase1_policy import write_allowed,member_grants
    with SessionLocal() as db:
        m=db.get(models.Member,employee['member'])
        data=member_grants(db,t)[m.id][0][1]
        assert data['enabled'] is True and write_allowed(m,data)
    monkeypatch.setenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST',t+':'+employee['member'])
    assert as_admin('write',False).status_code==200
    with SessionLocal() as db:
        m=db.get(models.Member,employee['member']);data=member_grants(db,t)[m.id][0][1]
        assert not write_allowed(m,data)
    assert as_admin('employee',False).status_code==200
    assert call(role='employee').status_code==403
    page=c.get('/mcp-link/callback?code=not-a-real-token&state=x')
    assert page.status_code==200 and page.headers['cache-control']=='no-store'
    assert 'not-a-real-token' not in page.text and "frame-ancestors 'none'" in page.headers['content-security-policy']


def test_enrollment_pod_scope_and_cancel(workspace,monkeypatch):
    from urllib.parse import parse_qs,urlsplit
    t,o,ids,call,c=workspace
    configure_enrollment(monkeypatch)
    with SessionLocal() as db:
        db.add(models.Pod(id='p'+t,tenant_id=t,name='Pod'))
        db.flush()
        a=db.get(models.Member,ids['admin']['member']);a.pod_id='p'+t;a.additional_permissions=['manage_mcp_access']
        db.commit()
    delegated=call(role='admin').json()
    assert delegated['employees']==[]
    assert call(role='admin',method='PUT',body=dict(action='invite',enabled=True,expected_revision=delegated['revision'],member_id=ids['employee']['member'])).status_code==404
    assert save(call,'invite',True,policy(call)['revision'],ids['employee']['member']).status_code==200
    started=enrollment_call(c,ids['employee'],'/start');assert started.status_code==200
    state=parse_qs(urlsplit(started.json()['url']).query)['state'][0]
    assert save(call,'invite',False,policy(call)['revision'],ids['employee']['member']).status_code==200
    monkeypatch.setattr(enrollment,'exchange',lambda *args:pytest.fail('Cancelled link must not reach provider'))
    assert enrollment_call(c,ids['employee'],'/complete',{'state':state,'code':'irrelevant'}).status_code==409


def test_enrollment_exchange_requires_verified_matching_identity(monkeypatch,caplog):
    import base64
    from types import SimpleNamespace
    cfg=(CFG.issuer,'clockbook-enrollment','https://clockbook.example/mcp-link/callback')
    data={'nonce':'expected-nonce','email':'employee@example.test','verifier':'secret-verifier'}
    n=int(time.time())
    claims=dict(iss=cfg[0],aud=cfg[1],azp=cfg[1],nonce=data['nonce'],iat=n,exp=n+300,auth_time=n,
                email=data['email'],email_verified=True,sub='immutable-subject')
    info=dict(sub=claims['sub'],email=claims['email'],email_verified=True)
    def enc(value):
        return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip('=')
    class FakeHTTP:
        def __init__(self,**kw):assert kw['follow_redirects'] is False and kw['trust_env'] is False
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def post(self,url,data):
            assert url==cfg[0]+'/protocol/openid-connect/token'
            assert data['code_verifier']=='secret-verifier' and data['redirect_uri']==cfg[2]
            body={'id_token':enc({'alg':'RS256'})+'.'+enc(claims)+'.signature','access_token':'access','token_type':'Bearer'}
            return SimpleNamespace(status_code=200,content=b'{}',json=lambda:body)
        def get(self,url,headers):
            assert url==cfg[0]+'/protocol/openid-connect/userinfo' and headers=={'Authorization':'Bearer access'}
            return SimpleNamespace(status_code=200,content=b'{}',json=lambda:info)
    monkeypatch.setattr(enrollment.httpx,'Client',FakeHTTP)
    assert enrollment.exchange(cfg,'code',data)=='immutable-subject'
    for key,wrong,reason in [('email_verified',False,'EMAIL-VERIFIED'),('email','other@example.test','EMAIL-MATCH'),
        ('nonce','wrong','NONCE'),('aud','other','AUDIENCE'),('iss','https://other.example','ISSUER'),
        ('auth_time',n-900,'AUTH-TIME'),('exp',n-1,'TOKEN-TIME')]:
        before=claims[key];claims[key]=wrong
        with pytest.raises(enrollment.HTTPException) as error:enrollment.exchange(cfg,'private-auth-code',data)
        assert error.value.status_code==409 and f'[MCP-LINK-{reason}]' in error.value.detail
        claims[key]=before
    for key,wrong,reason in [('sub','another','USERINFO-SUBJECT'),('email_verified',False,'USERINFO-VERIFIED'),
                            ('email','other@example.test','USERINFO-EMAIL')]:
        before=info[key];info[key]=wrong
        with pytest.raises(enrollment.HTTPException) as error:enrollment.exchange(cfg,'private-auth-code',data)
        assert error.value.status_code==409 and f'[MCP-LINK-{reason}]' in error.value.detail
        info[key]=before
    assert all(secret not in caplog.text for secret in ['secret-verifier','private-auth-code','immutable-subject','employee@example.test','other@example.test','expected-nonce'])


def test_enrollment_subject_cannot_move_between_workspaces(workspace,monkeypatch):
    from urllib.parse import parse_qs,urlsplit
    t,o,ids,call,c=workspace
    configure_enrollment(monkeypatch)
    with SessionLocal() as db:
        change(db,o,'bind',CFG.issuer,ids['outside']['subject'],ids['outside']['member'])
    assert save(call,'invite',True,policy(call)['revision'],ids['employee']['member']).status_code==200
    started=enrollment_call(c,ids['employee'],'/start');assert started.status_code==200
    state=parse_qs(urlsplit(started.json()['url']).query)['state'][0]
    monkeypatch.setattr(enrollment,'exchange',lambda *args:ids['outside']['subject'])
    assert enrollment_call(c,ids['employee'],'/complete',{'state':state,'code':'code'}).status_code==409
    with SessionLocal() as db:
        assert not grant_rows(db,t)
        assert len(grant_rows(db,o))==1


def test_enrollment_diagnostic_failure_preserves_invitation_and_requires_new_attempt(workspace,monkeypatch,caplog):
    from urllib.parse import parse_qs,urlsplit
    t,o,ids,call,c=workspace
    configure_enrollment(monkeypatch)
    employee=ids['employee']
    assert save(call,'invite',True,policy(call)['revision'],employee['member']).status_code==200
    invited=enrollment_call(c,employee,'').json()
    start=enrollment_call(c,employee,'/start')
    state=parse_qs(urlsplit(start.json()['url']).query)['state'][0]
    def rejected(*args):raise enrollment.unavailable('EMAIL-VERIFIED')
    monkeypatch.setattr(enrollment,'exchange',rejected)
    payload={'state':state,'code':'private-provider-code'}
    result=enrollment_call(c,employee,'/complete',payload)
    assert result.status_code==409 and '[MCP-LINK-EMAIL-VERIFIED]' in result.json()['detail']
    assert 'private-provider-code' not in result.text+caplog.text and state not in result.text+caplog.text
    assert result.headers['cache-control']=='no-store'
    assert enrollment_call(c,employee,'').json()==invited
    assert '[MCP-LINK-ATTEMPT]' in enrollment_call(c,employee,'/complete',payload).json()['detail']
    with SessionLocal() as db:assert not grant_rows(db,t)
    assert save(call,'invite',False,policy(call)['revision'],employee['member']).status_code==200
    assert enrollment_call(c,employee,'').json()=={'available':False}
    assert save(call,'invite',True,policy(call)['revision'],employee['member']).status_code==200
    assert enrollment_call(c,employee,'').json()['invitation_ref']!=invited['invitation_ref']



def test_demo_admin_mcp_settings_follow_delegated_staff_scope(workspace,monkeypatch):
    t,o,ids,call,c=workspace
    configure_enrollment(monkeypatch)
    monkeypatch.setenv('CLOCKBOOK_MCP_POLICY_ENABLE_ALLOWED','true')
    owner,employee,admin=ids['owner'],ids['employee'],ids['admin']
    second_owner_id='extra-super-'+t
    # An actual Super Admin may preview the delegated view without changing
    # their real role. Include another same-workspace Super Admin and a pod
    # restricted admin to test the server-side projection, not CSS hiding.
    with SessionLocal() as db:
        db.add(models.Pod(id='pod-a-'+t,tenant_id=t,name='A'))
        db.add(models.Pod(id='pod-b-'+t,tenant_id=t,name='B'))
        db.flush()
        db.get(models.Member,owner['member']).pod_id='pod-a-'+t
        db.get(models.Member,employee['member']).pod_id='pod-a-'+t
        db.get(models.Member,admin['member']).pod_id='pod-b-'+t
        db.add(models.User(id=second_owner_id,email=second_owner_id+'@example.test',status='active'))
        db.flush()
        db.add(models.Member(id=second_owner_id,tenant_id=t,user_id=second_owner_id,name='Other super admin',role='super_admin',pod_id='pod-a-'+t))
        db.commit()
    def demo(**kwargs):return call(demo_admin=True,**kwargs)
    def scoped_change(action,enabled,member_id=None):
        return save(demo,action,enabled,policy(demo)['revision'],member_id)
    full=policy(call)
    assert full['can_manage_workspace'] and full['can_enable']
    assert {x['id'] for x in full['employees']}=={owner['member'],employee['member'],admin['member'],second_owner_id}
    p=policy(demo)
    assert not p['can_manage_workspace'] and not p['can_enable']
    assert [x['id'] for x in p['employees']]==[employee['member']]
    assert scoped_change('workspace',True).status_code==403
    assert scoped_change('workspace',False).status_code==403
    for member_id in (owner['member'],second_owner_id,admin['member'],ids['outside']['member']):
        for action in ('invite','employee','write'):
            assert scoped_change(action,True,member_id).status_code==404
    assert call(role='employee',demo_admin=True).status_code==403
    assert call(role='admin',demo_admin=True).status_code==403
    assert demo(workspace_id=o).status_code==403
    assert scoped_change('invite',True,employee['member']).status_code==200
    assert policy(demo)['employees'][0]['invited']
    assert scoped_change('invite',False,employee['member']).status_code==200
    with SessionLocal() as db:change(db,t,'bind',CFG.issuer,employee['subject'],employee['member'])
    result=scoped_change('employee',True,employee['member'])
    assert result.status_code==200
    assert [x['id'] for x in result.json()['employees']]==[employee['member']]
    assert not result.json()['can_manage_workspace']
    result=scoped_change('write',True,employee['member'])
    assert result.status_code==200 and result.json()['employees'][0]['write_allowed']
    assert scoped_change('write',False,employee['member']).status_code==200
    assert scoped_change('employee',False,employee['member']).status_code==200
    with SessionLocal() as db:
        assert db.get(models.Member,owner['member']).role=='super_admin'
        assert db.get(models.Member,employee['member']).role=='member'
        assert setting(db,t,ENABLE_KEY) is None
        assert any(x.changes.get('source')=='clockbook_settings_demo_admin' for x in
            db.query(models.AuditEvent).filter_by(tenant_id=t,entity_type='mcp_phase1').all())
    # Full mode continues to work. The workspace-wide control is unchanged.
    assert save(call,'workspace',True,policy(call)['revision']).status_code==200
    assert policy(call)['enabled']
