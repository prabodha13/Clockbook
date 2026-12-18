"""Real scoped SQLite proposals/transactions, mocked OAuth and live Karbon reads."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import copy
import json
import uuid

import pytest
from fastapi.testclient import TestClient
from fastapi import HTTPException
from database import SessionLocal
import models as m
import main as core
import mcp_write_actions as actions
import mcp_write_service as service
from mcp_phase1_identity import create_app
from mcp_phase1_grants import change
from test_mcp_phase2_reads import scope, CFG  # shared actual OAuth and tenant fixture


@pytest.fixture
def writes(scope,monkeypatch):
    s=scope
    monkeypatch.setenv('CLOCKBOOK_MCP_PHASE34_ENABLED','true')
    monkeypatch.setenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST',f'{s.tenant}:{s.actor}')
    s.gateway=TestClient(create_app(CFG,inspect_token=s.inspect,read_enabled=True,proposals_enabled=True))
    s.browser=TestClient(core.app)
    s.dest=(datetime.now(timezone.utc).date()+timedelta(days=3)).isoformat()
    with SessionLocal() as db:
        s.browser_token=db.query(m.Session).filter_by(tenant_id=s.tenant,member_id=s.actor).one().token
        s.bank=db.query(m.BankAccount).filter_by(tenant_id=s.tenant,client_id=s.client,name='Operating account').one().id
        # Make the synthetic predecessor's mapping and task agree with the actual template/account slot.
        old=db.get(m.TaskInstance,s.submitted);old.role='Accounting Associate';old.bank_account_id=s.bank;old.bank_account_name='Operating account';old.period_types=['monthly'];old.period_type='monthly';old.period_year=2026;old.period_number=11
        mapping=db.query(m.KarbonPilotTaskMapping).filter_by(tenant_id=s.tenant,task_id=old.id).one();mapping.slot=f'template:{s.tt}:{s.bank}'
        db.commit()
    s.browser_headers={'Authorization':'Bearer '+s.browser_token,'X-ClockBook-Instance':'original-browser'}
    # The production adapter still performs local matching, assignment, binding, gate and session checks.
    monkeypatch.setattr(core,'_karbon_headers',lambda db:{'Authorization':'Bearer private','AccessKey':'private'})
    monkeypatch.setattr(core,'_karbon_pilot_dynamic_identity',lambda db,member,headers:(s.email,'verified'))
    class FakeClient:
        def __init__(self,**kwargs):assert kwargs['follow_redirects'] is False
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def get(self,url,**kwargs):
            row=next((r for r in s.rows if r['WorkItemKey']==url.rsplit('/',1)[-1]),None)
            return SimpleNamespace(status_code=200 if row else 404,json=lambda:copy.deepcopy(row))
    monkeypatch.setattr(actions.kp.httpx,'Client',FakeClient)
    def call(name,args,headers=None):return s.gateway.post('/internal/mcp/proposal',headers=headers or s.headers,json={'tool':name,'arguments':args})
    s.call=call
    def prep(tasks,request_id=None):return call('prepare_task_creation',{'request_id':request_id or uuid.uuid4().hex,'tasks':tasks})
    s.prep=prep
    def ordinary(**kw):return dict({'kind':'ordinary','client_id':s.client,'name':'Review new invoices','work_role':'Accounting Associate','task_type':'Ad hoc','planned_date':s.dest},**kw)
    s.ordinary=ordinary
    def imp(**kw):return dict({'kind':'karbon_import','client_id':s.client,'karbon_work_id':s.work_new,'expected_deadline':'2026-12-14','work_role':'Accounting Associate','task_type':'Bookkeeping','template_task_id':s.tt,'bank_account_id':s.bank,'planned_date':s.dest},**kw)
    s.imp=imp
    def review(pid,headers=None):return s.browser.get('/api/mcp/proposals/'+pid,headers=headers or s.browser_headers)
    s.review=review
    def approval(pid,headers=None,**kw):
        r=review(pid,headers);assert r.status_code==200,r.text
        # Review is intentionally distinct from the actual POST confirmation.
        payload=dict({'digest':r.json()['digest'],'confirm':True,'confirm_outstanding':True,'confirm_late':True},**kw)
        return s.browser.post('/api/mcp/proposals/'+pid+'/approve',headers=headers or s.browser_headers,json=payload)
    s.approval=approval
    return s


def get_ok(r):
    assert r.status_code==200,r.text
    return r.json()


def db_snapshot(s):
    with SessionLocal() as db:
        db.info['tenant_id']=s.tenant
        return {model.__name__:sorted(json.dumps({c.key:getattr(t,c.key) for c in model.__table__.columns},sort_keys=True,default=str) for t in db.query(model).all())
                for model in (m.TaskInstance,m.KarbonPilotTaskMapping,m.KarbonPlannerWork,m.PlannerWorkItem,m.Session,m.KarbonPlannerSnapshot,m.Member)}


def test_prepare_no_operational_mutation_and_receipt_requires_browser(writes):
    s=writes;before=db_snapshot(s)
    p=get_ok(s.prep([s.ordinary()]))
    assert p['status']=='awaiting_confirmation' and p['results']==[] and 'digest' not in p
    assert p['items'][0]['period_required_at_completion'] is True
    assert get_ok(s.call('execute_approved_action',{'proposal_id':p['proposal_id']}))['status']=='awaiting_confirmation'
    assert get_ok(s.review(p['proposal_id']))['status']=='awaiting_confirmation'
    assert db_snapshot(s)==before
    assert s.browser.post('/api/mcp/proposals/'+p['proposal_id']+'/approve',headers=s.headers,json={'digest':'0'*64,'confirm':True}).status_code==401
    assert db_snapshot(s)==before


def test_ordinary_batch_confirmation_and_replay(writes):
    s=writes;request='same_request_123';tasks=[s.ordinary(),s.ordinary(name='Review sales')]
    p=get_ok(s.prep(tasks,request))
    assert get_ok(s.prep(tasks,request))['proposal_id']==p['proposal_id']
    assert s.prep([s.ordinary(name='Changed')],request).status_code==409
    assert s.approval(p['proposal_id'],digest='0'*64).status_code==409
    done=get_ok(s.approval(p['proposal_id']));assert done['status']=='executed' and len(done['results'])==2
    assert get_ok(s.approval(p['proposal_id']))==done
    assert get_ok(s.call('execute_approved_action',{'proposal_id':p['proposal_id']}))==done
    with SessionLocal() as db:
        rows=db.query(m.TaskInstance).filter(m.TaskInstance.id.in_([x['task_id'] for x in done['results']])).all()
        assert len(rows)==2 and all(t.owner_id==s.actor and t.status=='todo' and t.segments==[] and t.submitted_at is None and t.execution_date.isoformat()==s.dest for t in rows)
        assert db.query(m.AuditEvent).filter_by(tenant_id=s.tenant,action='mcp_proposal_approve',entity_id=p['proposal_id']).count()==2
    assert s.prep([s.ordinary()]).status_code==409


@pytest.mark.parametrize('kind',['foreign','pod','owner','hidden','excluded','invalid_period','missing_bank','wrong_bank','foreign_template','duplicate','past','invalid_date'])
def test_creation_validation_rejects_invalid_proposals(writes,kind):
    s=writes;t=s.ordinary();tasks=[t]
    if kind=='foreign':t['client_id']=s.foreign_client
    elif kind=='pod':t['client_id']=s.restricted
    elif kind=='owner':t['owner_id']=s.other
    elif kind=='hidden':t['work_role']='Super Admin'
    elif kind=='excluded':t['task_type']=core.BUILTIN_HELPING_TASK_TYPE
    elif kind=='invalid_period':t['period']={'type':'monthly','year':2026,'number':13}
    elif kind=='missing_bank':t['template_task_id']=s.tt
    elif kind=='wrong_bank':t.update(template_task_id=s.tt,bank_account_id='foreign_account')
    elif kind=='foreign_template':t.update(template_task_id=s.foreign_tt)
    elif kind=='duplicate':tasks.append(dict(t))
    elif kind=='past':t['planned_date']='2000-01-01'
    elif kind=='invalid_date':t['planned_date']='2026-02-30'
    before=db_snapshot(s);r=s.prep(tasks)
    assert r.status_code==409 and r.json()=={'error':'unavailable'};assert db_snapshot(s)==before


def test_karbon_mandatory_template_import_then_continuation(writes):
    s=writes
    for bad in [s.imp(template_task_id=None,bank_account_id=None),s.imp(template_task_id=s.wrong_tt,bank_account_id=None),s.imp(bank_account_id=None),s.imp(karbon_work_id=s.work_wrong_assignee),s.imp(expected_deadline=None)]:
        assert s.prep([bad]).status_code==409
    p=get_ok(s.prep([s.imp()]));assert p['items'][0]['template_policy']=='mandatory' and p['items'][0]['requires_outstanding_confirmation']
    before=db_snapshot(s)
    assert s.approval(p['proposal_id'],confirm_outstanding=False).status_code==409
    assert s.approval(p['proposal_id'],confirm_late=False).status_code==409
    assert db_snapshot(s)==before
    result=get_ok(s.approval(p['proposal_id']));taskid=result['results'][0]['task_id']
    with SessionLocal() as db:
        t=db.get(m.TaskInstance,taskid);assert t.period_required and t.period_type is None and t.tracks_number_label=='Bills' and t.bank_account_id==s.bank
        par=db.query(m.KarbonPlannerWork).filter_by(tenant_id=s.tenant,work_key=s.work_new).one();assert {x['task_id'] for x in par.task_links}=={taskid}
    assert s.prep([s.imp()]).status_code==409
    # Use the existing submitted predecessor; its previous time/counts must stay byte-for-byte unchanged.
    def prior():
        with SessionLocal() as db:
            row=db.get(m.TaskInstance,s.submitted);return {c.key:copy.deepcopy(getattr(row,c.key)) for c in m.TaskInstance.__table__.columns}
    previous=prior();c=get_ok(s.prep([{'kind':'continuation','previous_task_id':s.submitted,'planned_date':s.dest}]))
    assert c['items'][0]['operation']=='continue' and c['items'][0]['period']['number']==11
    done=get_ok(s.approval(c['proposal_id']));newid=done['results'][0]['task_id']
    assert prior()==previous
    with SessionLocal() as db:
        successor=db.get(m.TaskInstance,newid);assert successor.segments==[] and successor.end_count is None and successor.status=='todo' and successor.bank_account_id==s.bank
        parent=db.get(m.KarbonPlannerWork,s.karbon_parent);assert {x['task_id'] for x in parent.task_links}=={s.submitted,newid}
        mapping=db.query(m.KarbonPilotTaskMapping).filter_by(task_id=newid).one();assert mapping.slot.endswith('|cycle|2') and mapping.work_key==s.work_linked
    assert s.prep([{'kind':'continuation','previous_task_id':s.submitted,'planned_date':s.dest}]).status_code==409
    assert s.prep([{'kind':'continuation','previous_task_id':newid,'planned_date':s.dest}]).status_code==409


def test_karbon_live_change_or_outage_blocks_approval(writes):
    s=writes;p=get_ok(s.prep([s.imp()]));before=db_snapshot(s)
    row=next(r for r in s.rows if r['WorkItemKey']==s.work_new);row['DeadlineDate']='2026-12-31'
    assert s.approval(p['proposal_id']).status_code==409;assert db_snapshot(s)==before
    row['DeadlineDate']='2026-12-14';row['PrimaryStatus']='Completed'
    assert s.approval(p['proposal_id']).status_code==409;assert db_snapshot(s)==before
    row['PrimaryStatus']='Ready To Start';row['AssigneeEmailAddress']=s.other_email
    assert s.approval(p['proposal_id']).status_code==409;assert db_snapshot(s)==before


def test_plan_moves_only_dates_preserves_history_and_deadlines(writes):
    s=writes
    def snap():
        with SessionLocal() as db:
            task=db.get(m.TaskInstance,s.queued);parent=db.get(m.PlannerWorkItem,s.parent)
            return ({c.key:copy.deepcopy(getattr(task,c.key)) for c in m.TaskInstance.__table__.columns if c.key not in ('execution_date','plan_for_later','last_missed_plan_date')},
                    {c.key:copy.deepcopy(getattr(parent,c.key)) for c in m.PlannerWorkItem.__table__.columns})
    before=snap();moves=[{'task_id':s.queued,'expected_planned_date':s.today.isoformat(),'new_planned_date':s.dest},{'task_id':s.available,'expected_planned_date':None,'new_planned_date':s.dest}]
    p=get_ok(s.call('prepare_work_plan',{'request_id':'plan_request_123','moves':moves}));assert p['items'][0]['after_deadline']
    assert s.approval(p['proposal_id'],confirm_late=False).status_code==409
    done=get_ok(s.approval(p['proposal_id']));assert len(done['results'])==2 and snap()==before
    with SessionLocal() as db:assert db.get(m.TaskInstance,s.queued).execution_date.isoformat()==s.dest
    assert s.call('prepare_work_plan',{'request_id':'stale_request_123','moves':moves}).status_code==409


@pytest.mark.parametrize('attribute',['other_task','foreign_task','submitted','paused','bad_client_task','help_task'])
def test_plan_forbidden_rows(writes,attribute):
    s=writes;r=s.call('prepare_work_plan',{'request_id':uuid.uuid4().hex,'moves':[{'task_id':getattr(s,attribute),'expected_planned_date':None,'new_planned_date':s.dest}]})
    assert r.status_code==409 and r.json()=={'error':'unavailable'}


def test_group_cannot_be_partially_moved(writes):
    s=writes
    with SessionLocal() as db:
        par=db.get(m.PlannerWorkItem,s.parent);par.task_links=[*par.task_links,{'task_id':s.available,'owner_id':s.actor}];db.commit()
    first={'task_id':s.queued,'expected_planned_date':s.today.isoformat(),'new_planned_date':s.dest}
    second={'task_id':s.available,'expected_planned_date':None,'new_planned_date':None}
    assert s.call('prepare_work_plan',{'request_id':'group_request_123','moves':[first]}).status_code==409
    assert s.call('prepare_work_plan',{'request_id':'group_request_124','moves':[first,second]}).status_code==409
    second['new_planned_date']=s.dest
    p=get_ok(s.call('prepare_work_plan',{'request_id':'group_request_125','moves':[first,second]}));assert get_ok(s.approval(p['proposal_id']))['status']=='executed'


def test_revocation_stale_approval_and_expired(writes,monkeypatch):
    s=writes;p=get_ok(s.prep([s.ordinary()]));before=db_snapshot(s)
    with SessionLocal() as db:change(db,s.tenant,'revoke',CFG.issuer,s.subject)
    assert s.call('execute_approved_action',{'proposal_id':p['proposal_id']}).status_code==401
    assert s.review(p['proposal_id']).status_code==409
    assert db_snapshot(s)==before


def test_partial_batch_failure_rolls_back_all(writes,monkeypatch):
    s=writes;p=get_ok(s.prep([s.ordinary(),s.ordinary(name='Second task')]));before=db_snapshot(s)
    original=core._create_task_record;calls=[]
    def failure(*args,**kwargs):
        if kwargs.get('persist',True):
            calls.append(1)
            if len(calls)==2:raise RuntimeError('PRIVATE_INTERNAL_ERROR')
        return original(*args,**kwargs)
    monkeypatch.setattr(core,'_create_task_record',failure)
    r=s.approval(p['proposal_id']);assert r.status_code==409 and 'PRIVATE' not in r.text
    assert db_snapshot(s)==before
    assert get_ok(s.call('execute_approved_action',{'proposal_id':p['proposal_id']}))['status']=='awaiting_confirmation'


def test_disabled_flag_and_restricted_fields(writes,monkeypatch):
    s=writes;assert get_ok(s.browser.get('/api/mcp/proposals/available',headers=s.browser_headers))=={'available':True}
    assert s.call('approve_proposal',{}).status_code==409
    assert s.call('prepare_task_creation',{'request_id':'bad_request_123','tasks':[s.ordinary()],'confirmed':True}).status_code==409
    assert s.call('execute_approved_action',{'proposal_id':'mcp_'+'a'*32,'confirm':True}).status_code==409
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE34_ENABLED')
    assert get_ok(s.browser.get('/api/mcp/proposals/available',headers=s.browser_headers))=={'available':False}
    assert s.prep([s.ordinary()]).status_code==403


def test_write_allowlist_default_closed(writes,monkeypatch):
    s=writes
    p=get_ok(s.prep([s.ordinary()]))
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST')
    assert s.prep([s.ordinary()]).status_code==409
    assert s.review(p['proposal_id']).status_code==409
    assert get_ok(s.browser.get('/api/mcp/proposals/available',headers=s.browser_headers))=={'available':False}

def test_proposal_expiry(writes,monkeypatch):
    s=writes;p=get_ok(s.prep([s.ordinary()]));before=db_snapshot(s)
    monkeypatch.setattr(service,'now',lambda:p['expires_at']+1)
    assert get_ok(s.review(p['proposal_id']))['status']=='expired'
    assert s.approval(p['proposal_id']).status_code==409
    assert db_snapshot(s)==before


def pending(s,headers=None):
    return s.browser.get('/api/mcp/proposals/pending',headers=headers or s.browser_headers)


def test_pending_inbox_read_only_and_exactly_once_approval(writes):
    s=writes
    before=db_snapshot(s)
    assert get_ok(pending(s))=={'proposals':[]}
    p=get_ok(s.prep([s.ordinary()]));q=get_ok(s.prep([s.ordinary(name='Second pending task')]))
    response=pending(s)
    assert response.headers['cache-control']=='no-store'
    items=get_ok(response)['proposals']
    assert {i['proposal_id'] for i in items}=={p['proposal_id'],q['proposal_id']}
    assert set(items[0])=={'proposal_id','created_at','expires_at','operation','name','client_name','item_count'}
    assert db_snapshot(s)==before
    review=get_ok(s.review(p['proposal_id']))
    assert review['digest'] and review['status']=='awaiting_confirmation'
    done=get_ok(s.approval(p['proposal_id']))
    assert get_ok(s.approval(p['proposal_id']))==done
    assert [i['proposal_id'] for i in get_ok(pending(s))['proposals']]==[q['proposal_id']]


def test_pending_inbox_browser_session_only(writes):
    s=writes;get_ok(s.prep([s.ordinary()]))
    assert pending(s,s.headers).status_code==401
    assert pending(s,{'Authorization':'Bearer '+s.browser_token}).status_code==409
    assert pending(s,{**s.browser_headers,'X-ClockBook-Instance':'other-browser'}).status_code==401
    with SessionLocal() as db:
        session=db.get(m.Session,s.browser_token)
        session.last_seen_at=datetime.now(timezone.utc).replace(tzinfo=None)-timedelta(seconds=80)
        db.commit()
    assert pending(s).status_code==409
    assert len(model_pending(s)['proposals'])==1


def test_pending_inbox_excludes_expired_and_policy_invalidated(writes,monkeypatch):
    s=writes;p=get_ok(s.prep([s.ordinary()]))
    with SessionLocal() as db:
        db.get(m.McpActionProposal,p['proposal_id']).expires_at=service.now()
        db.commit()
    assert get_ok(pending(s))=={'proposals':[]}
    q=get_ok(s.prep([s.ordinary(name='New proposal')]))
    with SessionLocal() as db:
        from mcp_phase1_policy import bump_revision
        bump_revision(db,s.tenant)
        db.commit()
    assert get_ok(pending(s))=={'proposals':[]}
    assert s.review(q['proposal_id']).status_code==409


def test_pending_inbox_excludes_inaccessible_and_tampered_preview(writes):
    s=writes;p=get_ok(s.prep([s.ordinary()]))
    q=get_ok(s.prep([s.ordinary(name='Second task')]))
    with SessionLocal() as db:
        db.get(m.McpActionProposal,q['proposal_id']).digest='0'*64
        db.commit()
    assert [i['proposal_id'] for i in get_ok(pending(s))['proposals']]==[p['proposal_id']]
    result=model_pending(s);assert result['partial'] and [i['proposal_id'] for i in result['proposals']]==[p['proposal_id']]
    with SessionLocal() as db:
        db.get(m.Client,s.client).pod_id=s.other_pod;db.commit()
    assert get_ok(pending(s))=={'proposals':[]}
    result=model_pending(s);assert result['partial'] and not result['proposals']


def test_pending_inbox_own_member_user_and_tenant_only(writes,monkeypatch):
    s=writes
    # Give two other genuine browser identities access; do not publish the first employee's proposals.
    with SessionLocal() as db:
        for tenant,member,user,token in [(s.tenant,s.other,s.other_user,'other-'+s.other),(s.foreign,s.outsider,s.foreign_user,'foreign-'+s.outsider)]:
            db.add(m.Session(tenant_id=tenant,member_id=member,user_id=user,token=token,
                             instance_id='original-browser',last_seen_at=datetime.now(timezone.utc).replace(tzinfo=None)))
        db.commit()
        change(db,s.tenant,'grant',CFG.issuer,'other-'+s.subject,s.other)
    with SessionLocal() as db:change(db,s.foreign,'enable')
    with SessionLocal() as db:change(db,s.foreign,'grant',CFG.issuer,'foreign-'+s.subject,s.outsider)
    monkeypatch.setenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST',f'{s.tenant}:{s.actor},{s.tenant}:{s.other},{s.foreign}:{s.outsider}')
    p=get_ok(s.prep([s.ordinary()]))
    for token in ('other-'+s.other,'foreign-'+s.outsider):
        headers={'Authorization':'Bearer '+token,'X-ClockBook-Instance':'original-browser'}
        assert get_ok(pending(s,headers))=={'proposals':[]}
        assert s.review(p['proposal_id'],headers).status_code==409
    assert [i['proposal_id'] for i in get_ok(pending(s))['proposals']]==[p['proposal_id']]
    # Grant activation starts at the next second. Issue fresh tokens after it.
    s.timestamp+=1
    async def inspect(cfg,token):
        return s.claims(sub=token,iat=s.timestamp)
    with TestClient(create_app(CFG,inspect_token=inspect,read_enabled=True,proposals_enabled=True)) as other_gateway:
        for token in ('other-'+s.subject,'foreign-'+s.subject):
            response=other_gateway.post('/internal/mcp/proposal',headers={**s.headers,'Authorization':'Bearer '+token},
                json={'tool':'get_my_pending_proposals','arguments':{}})
            result=get_ok(response);assert result['proposals']==[] and not result['partial']
    assert [i['proposal_id'] for i in model_pending(s)['proposals']]==[p['proposal_id']]
    with SessionLocal() as db:
        # A row with the same member but mismatched user must never appear.
        db.get(m.McpActionProposal,p['proposal_id']).user_id=s.other_user;db.commit()
    assert get_ok(pending(s))=={'proposals':[]}
    assert model_pending(s)['proposals']==[]


def test_pending_inbox_revocation_and_disabled_flag(writes,monkeypatch):
    s=writes;get_ok(s.prep([s.ordinary()]))
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST')
    assert pending(s).status_code==409
    monkeypatch.setenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST',f'{s.tenant}:{s.actor}')
    with SessionLocal() as db:change(db,s.tenant,'revoke',CFG.issuer,s.subject)
    assert pending(s).status_code==409
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE34_ENABLED')
    assert pending(s).status_code==409


def test_two_hour_proposal_survives_oauth_expiry_but_requires_live_browser(writes,monkeypatch):
    s=writes;before=db_snapshot(s)
    p=get_ok(s.prep([s.ordinary()],'two_hour_request_123'))
    created=service.now()
    assert created-1+7200<=p['expires_at']<=created+7200
    assert db_snapshot(s)==before
    # The original token expires after 299 seconds. A model cannot use it
    # beyond expiry, but the same employee's browser may still approve.
    monkeypatch.setattr('mcp_phase1_identity.time.time',lambda:s.timestamp+3600)
    assert s.call('execute_approved_action',{'proposal_id':p['proposal_id']}).status_code==401
    assert pending(s,s.headers).status_code==401
    assert [i['proposal_id'] for i in get_ok(pending(s))['proposals']]==[p['proposal_id']]
    review=get_ok(s.review(p['proposal_id']))
    assert review['expires_at']==p['expires_at'] and review['status']=='awaiting_confirmation'
    assert db_snapshot(s)==before
    done=get_ok(s.approval(p['proposal_id']))
    assert done['status']=='executed' and len(done['results'])==1
    assert get_ok(s.approval(p['proposal_id']))==done


def test_two_hour_deadline_is_fixed_and_expires_at_exact_boundary(writes,monkeypatch):
    s=writes;before=db_snapshot(s)
    task=s.ordinary()
    p=get_ok(s.prep([task],'fixed_two_hour_request'))
    # Retrying a request within the OAuth lifetime does not extend its validity.
    monkeypatch.setattr(service,'now',lambda:s.timestamp+60)
    assert get_ok(s.prep([task],'fixed_two_hour_request'))['expires_at']==p['expires_at']
    monkeypatch.setattr(service,'now',lambda:p['expires_at']-1)
    assert get_ok(s.review(p['proposal_id']))['status']=='awaiting_confirmation'
    monkeypatch.setattr(service,'now',lambda:p['expires_at'])
    assert get_ok(pending(s))=={'proposals':[]}
    assert get_ok(s.review(p['proposal_id']))['status']=='expired'
    assert s.approval(p['proposal_id']).status_code==409
    assert db_snapshot(s)==before


@pytest.mark.parametrize('revoke_kind',['employee','workspace','session','policy'])
def test_extended_proposal_still_invalidated_by_access_changes(writes,monkeypatch,revoke_kind):
    s=writes;p=get_ok(s.prep([s.ordinary()]));before=db_snapshot(s)
    monkeypatch.setattr('mcp_phase1_identity.time.time',lambda:s.timestamp+3600)
    with SessionLocal() as db:
        if revoke_kind=='employee':change(db,s.tenant,'revoke',CFG.issuer,s.subject)
        elif revoke_kind=='workspace':change(db,s.tenant,'disable')
        elif revoke_kind=='session':
            db.delete(db.get(m.Session,s.browser_token));db.commit()
        else:
            from mcp_phase1_policy import bump_revision
            bump_revision(db,s.tenant);db.commit()
    review=s.review(p['proposal_id'])
    assert review.status_code in (401,409)
    # Direct POST cannot bypass the failed review or access check.
    r=s.browser.post('/api/mcp/proposals/'+p['proposal_id']+'/approve',
                     headers=s.browser_headers,json={'digest':'0'*64,'confirm':True})
    assert r.status_code in (401,409)
    after=db_snapshot(s)
    if revoke_kind=='session':
        before.pop('Session');after.pop('Session')
    assert after==before


def test_planner_integration_status_prefetches_only_authorised_mcp_capability(writes,monkeypatch):
    s=writes
    def status():
        response=s.browser.get('/api/integrations/status',headers=s.browser_headers)
        return get_ok(response)
    assert status()['mcp_proposals_available'] is True
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST')
    assert status()['mcp_proposals_available'] is False
    monkeypatch.setenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST',f'{s.tenant}:{s.actor}')
    with SessionLocal() as db:change(db,s.tenant,'revoke',CFG.issuer,s.subject)
    assert status()['mcp_proposals_available'] is False
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE34_ENABLED')
    assert status()['mcp_proposals_available'] is False


def edit_browser(s,p,items,action='edit',headers=None,digest=None):
    return s.browser.post('/api/mcp/proposals/'+p['proposal_id']+'/draft',
        headers=headers or s.browser_headers,json={'digest':digest or p['digest'],'action':action,'items':items})


def draft_item(index,day):
    return {'index':index,'planned_date':day}


def test_draft_date_edit_removal_and_stale_digest(writes):
    s=writes;before=db_snapshot(s)
    p=get_ok(s.prep([s.ordinary(), s.ordinary(name='Second draft')], 'editable_draft_123'))
    original=get_ok(s.review(p['proposal_id']))
    detailed=get_ok(s.browser.get('/api/mcp/proposals/pending?details=true',headers=s.browser_headers))
    assert detailed['proposals'][0]['groups']==[0,1]
    newdate=(datetime.fromisoformat(s.dest)+timedelta(days=7)).date().isoformat()
    changed=get_ok(edit_browser(s,original,[draft_item(0,newdate),draft_item(1,None)]))['proposal']
    assert changed['expires_at']==p['expires_at'] and changed['digest']!=original['digest']
    assert [i['planned_date'] for i in changed['items']]==[newdate,None]
    assert db_snapshot(s)==before
    assert edit_browser(s,original,[draft_item(0,None)]).status_code==409
    assert s.approval(p['proposal_id'],digest=original['digest']).status_code==409
    assert edit_browser(s,changed,[draft_item(0,'2000-01-01')]).status_code==409
    kept=get_ok(edit_browser(s,changed,[draft_item(1,None)]))['proposal']
    assert [x['name'] for x in kept['items']]==['Second draft']
    assert db_snapshot(s)==before
    done=get_ok(s.approval(p['proposal_id']))
    assert len(done['results'])==1 and done['results'][0]['planned_date'] is None


def test_partial_approval_split_preserves_other_draft_and_expiry(writes):
    s=writes;before=db_snapshot(s)
    p=get_ok(s.prep([s.ordinary(),s.ordinary(name='Keep pending')]))
    r=get_ok(s.review(p['proposal_id']))
    split=get_ok(edit_browser(s,r,[draft_item(0,s.dest)],'split'))
    child,remaining=split['split'],split['proposal']
    assert child['proposal_id']!=remaining['proposal_id']
    assert remaining['proposal_id']==p['proposal_id']
    assert child['expires_at']==remaining['expires_at']==p['expires_at']
    assert child['items'][0]['name']=='Review new invoices'
    assert remaining['items'][0]['name']=='Keep pending'
    assert db_snapshot(s)==before
    done=get_ok(s.approval(child['proposal_id']))
    assert len(done['results'])==1
    pending_now=get_ok(pending(s))['proposals']
    assert [x['proposal_id'] for x in pending_now]==[remaining['proposal_id']]
    assert get_ok(s.review(remaining['proposal_id']))['items'][0]['name']=='Keep pending'
    assert get_ok(edit_browser(s,remaining,[]))['proposal'] is None
    assert get_ok(pending(s))=={'proposals':[]}


def test_linked_draft_cannot_be_split_removed_or_moved_individually(writes):
    s=writes
    with SessionLocal() as db:
        parent=db.get(m.PlannerWorkItem,s.parent)
        parent.task_links=[*parent.task_links,{'task_id':s.available,'owner_id':s.actor}]
        db.commit()
    p=get_ok(s.call('prepare_work_plan',{'request_id':'editable_linked_group','moves':[
        {'task_id':s.queued,'expected_planned_date':s.today.isoformat(),'new_planned_date':s.dest},
        {'task_id':s.available,'expected_planned_date':None,'new_planned_date':s.dest}]}))
    r=get_ok(s.review(p['proposal_id']))
    assert r['groups']==[0,0]
    before=db_snapshot(s)
    assert edit_browser(s,r,[draft_item(0,None),draft_item(1,s.dest)]).status_code==409
    assert edit_browser(s,r,[draft_item(0,s.dest)],'split').status_code==409
    assert edit_browser(s,r,[draft_item(0,s.dest)]).status_code==409
    assert db_snapshot(s)==before
    changed=get_ok(edit_browser(s,r,[draft_item(0,None),draft_item(1,None)]))['proposal']
    assert all(i['planned_date'] is None for i in changed['items'])
    result=model_pending(s)['proposals'][0]
    assert [i['group_index'] for i in result['items']]==[0,0]
    assert {i['task_id'] for i in result['items']}=={s.queued,s.available}
    assert all(i['planned_date'] is None for i in result['items'])
    assert db_snapshot(s)==before


def test_discarded_draft_cannot_be_replayed_or_edited(writes):
    s=writes;before=db_snapshot(s);request='discard_draft_123'
    p=get_ok(s.prep([s.ordinary()],request));r=get_ok(s.review(p['proposal_id']))
    assert edit_browser(s,r,[],headers=s.headers).status_code==401
    assert get_ok(edit_browser(s,r,[]))=={'proposal':None,'split':None}
    assert s.prep([s.ordinary()],request).status_code==409
    assert edit_browser(s,r,[draft_item(0,s.dest)]).status_code==409
    assert s.browser.post('/api/mcp/proposals/'+p['proposal_id']+'/approve',headers=s.browser_headers,json={'digest':r['digest'],'confirm':True}).status_code==409
    assert db_snapshot(s)==before


def test_draft_edit_rejects_revocation_expiry_and_unknown_fields(writes,monkeypatch):
    s=writes;p=get_ok(s.prep([s.ordinary()]));r=get_ok(s.review(p['proposal_id']))
    before=db_snapshot(s)
    assert edit_browser(s,r,[{'index':0,'planned_date':None,'owner_id':s.other}]).status_code==422
    monkeypatch.setattr(service,'now',lambda:p['expires_at'])
    assert edit_browser(s,r,[]).status_code==409
    assert db_snapshot(s)==before


def test_browser_split_reserve_keeps_every_draft_visible(writes):
    s=writes
    p=get_ok(s.prep([s.ordinary(name='Select me'),s.ordinary(name='Keep me')]))
    for i in range(9):
        get_ok(s.prep([s.ordinary(name=f'Pending {i}')]))
    assert len(get_ok(pending(s))['proposals'])==10
    r=get_ok(s.review(p['proposal_id']))
    child=get_ok(edit_browser(s,r,[draft_item(0,s.dest)],'split'))['split']
    assert len(get_ok(pending(s))['proposals'])==11
    result=model_pending(s);assert len(result['proposals'])==11 and not result['partial']
    assert s.prep([s.ordinary(name='Excess')]).status_code==409
    assert get_ok(s.approval(child['proposal_id']))['status']=='executed'
    assert len(get_ok(pending(s))['proposals'])==10


def stage_browser_plan(s,moves,request_id=None,headers=None):
    return s.browser.post('/api/mcp/proposals/plan',headers=headers or s.browser_headers,
                          json={'request_id':request_id or uuid.uuid4().hex,'moves':moves})


def test_browser_backlog_draft_then_approve_original_task(writes):
    s=writes;before=db_snapshot(s)
    moves=[{'task_id':s.available,'expected_planned_date':None,'new_planned_date':s.dest}]
    first=get_ok(stage_browser_plan(s,moves,'browser_existing_123'))
    assert first['status']=='awaiting_confirmation' and first['items'][0]['task_id']==s.available
    assert first['items'][0]['operation']=='move' and first['items'][0]['previous_planned_date'] is None
    assert get_ok(stage_browser_plan(s,moves,'browser_existing_123'))['proposal_id']==first['proposal_id']
    assert db_snapshot(s)==before
    assert stage_browser_plan(s,moves).status_code==409
    assert s.call('prepare_work_plan',{'request_id':'model_duplicate_123','moves':moves}).status_code==409
    done=get_ok(s.approval(first['proposal_id']))
    assert done['results']==[{'task_id':s.available,'planned_date':s.dest}]
    assert get_ok(s.approval(first['proposal_id']))==done
    with SessionLocal() as db:
        task=db.get(m.TaskInstance,s.available);assert task.execution_date.isoformat()==s.dest and task.status=='todo'
        assert db.query(m.AuditEvent).filter_by(tenant_id=s.tenant,action='mcp_proposal_browser_prepare',entity_id=first['proposal_id']).count()==2


def test_browser_replan_previously_approved_task_and_return_to_available(writes):
    s=writes
    first=get_ok(stage_browser_plan(s,[{'task_id':s.available,'expected_planned_date':None,'new_planned_date':s.dest}]))
    assert get_ok(s.approval(first['proposal_id']))['results']==[{'task_id':s.available,'planned_date':s.dest}]
    newdate=(datetime.fromisoformat(s.dest)+timedelta(days=7)).date().isoformat()
    before=db_snapshot(s)
    second=get_ok(stage_browser_plan(s,[{'task_id':s.available,'expected_planned_date':s.dest,'new_planned_date':newdate}]))
    assert db_snapshot(s)==before
    assert get_ok(s.approval(second['proposal_id']))['results']==[{'task_id':s.available,'planned_date':newdate}]
    before=db_snapshot(s)
    unplan=get_ok(stage_browser_plan(s,[{'task_id':s.available,'expected_planned_date':newdate,'new_planned_date':None}]))
    assert db_snapshot(s)==before
    assert get_ok(s.approval(unplan['proposal_id']))['results']==[{'task_id':s.available,'planned_date':None}]
    with SessionLocal() as db:
        task=db.get(m.TaskInstance,s.available)
        assert task.execution_date is None and task.plan_for_later and task.status=='todo'


def test_browser_draft_discard_leaves_original_available(writes):
    s=writes;before=db_snapshot(s)
    p=get_ok(stage_browser_plan(s,[{'task_id':s.available,'expected_planned_date':None,'new_planned_date':s.dest}]))
    reviewed=get_ok(s.review(p['proposal_id']))
    assert get_ok(edit_browser(s,reviewed,[]))=={'proposal':None,'split':None}
    assert db_snapshot(s)==before
    assert get_ok(pending(s))=={'proposals':[]}
    assert get_ok(stage_browser_plan(s,[{'task_id':s.available,'expected_planned_date':None,'new_planned_date':s.dest}]))['status']=='awaiting_confirmation'


def test_existing_model_move_prevents_duplicate_browser_draft(writes):
    s=writes;moves=[{'task_id':s.available,'expected_planned_date':None,'new_planned_date':s.dest}]
    p=get_ok(s.call('prepare_work_plan',{'request_id':'model_plan_first_123','moves':moves}))
    assert stage_browser_plan(s,moves).status_code==409
    assert [r['proposal_id'] for r in get_ok(pending(s))['proposals']]==[p['proposal_id']]


@pytest.mark.parametrize('attribute',['other_task','foreign_task','submitted','paused','bad_client_task','help_task'])
def test_browser_draft_cannot_move_out_of_scope_or_unqueued(writes,attribute):
    s=writes;before=db_snapshot(s)
    moves=[{'task_id':getattr(s,attribute),'expected_planned_date':None,'new_planned_date':s.dest}]
    assert stage_browser_plan(s,moves).status_code==409
    assert db_snapshot(s)==before


def test_browser_stage_requires_live_session_grant_and_closed_contract(writes,monkeypatch):
    s=writes;before=db_snapshot(s)
    moves=[{'task_id':s.available,'expected_planned_date':None,'new_planned_date':s.dest}]
    assert stage_browser_plan(s,moves,headers=s.headers).status_code==401
    assert stage_browser_plan(s,moves,headers={'Authorization':'Bearer '+s.browser_token}).status_code==409
    assert stage_browser_plan(s,[dict(moves[0],owner_id=s.other)]).status_code==422
    assert stage_browser_plan(s,[dict(moves[0],new_planned_date='2000-01-01')]).status_code==409
    assert stage_browser_plan(s,[dict(moves[0],expected_planned_date=s.dest)]).status_code==409
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST')
    assert stage_browser_plan(s,moves).status_code==409
    assert db_snapshot(s)==before


def test_browser_stage_linked_group_and_stale_normal_planner_move(writes):
    s=writes
    with SessionLocal() as db:
        par=db.get(m.PlannerWorkItem,s.parent);par.task_links=[*par.task_links,{'task_id':s.available,'owner_id':s.actor}];db.commit()
    moves=[{'task_id':s.queued,'expected_planned_date':s.today.isoformat(),'new_planned_date':s.dest},
           {'task_id':s.available,'expected_planned_date':None,'new_planned_date':s.dest}]
    assert stage_browser_plan(s,moves[:1]).status_code==409
    assert stage_browser_plan(s,[moves[0],dict(moves[1],new_planned_date=None)]).status_code==409
    p=get_ok(stage_browser_plan(s,moves))
    # My Work still uses the original endpoint; an actual move invalidates the draft.
    later=(datetime.now(timezone.utc).date()+timedelta(days=5)).isoformat()
    good=s.browser.patch('/api/workweek',headers=s.browser_headers,json={'task_ids':[s.queued,s.available],'execution_date':later,'expected_owner_id':s.actor})
    assert good.status_code==200,good.text
    before=db_snapshot(s)
    assert s.approval(p['proposal_id']).status_code==409
    assert db_snapshot(s)==before


def test_browser_backlog_draft_reschedules_imported_karbon_work(writes):
    s=writes
    imported=get_ok(s.approval(get_ok(s.prep([s.imp(planned_date=None)]))['proposal_id']))
    tid=imported['results'][0]['task_id']
    before=db_snapshot(s)
    p=get_ok(stage_browser_plan(s,[{'task_id':tid,'expected_planned_date':None,'new_planned_date':s.dest}]))
    assert p['items'][0]['karbon_work_id']==s.work_new
    assert db_snapshot(s)==before
    done=get_ok(s.approval(p['proposal_id']))
    assert done['results']==[{'task_id':tid,'planned_date':s.dest}]
    with SessionLocal() as db:
        parent=db.query(m.KarbonPlannerWork).filter_by(tenant_id=s.tenant,work_key=s.work_new).one()
        assert {x['task_id'] for x in parent.task_links}=={tid}
        assert db.query(m.KarbonPilotTaskMapping).filter_by(tenant_id=s.tenant,task_id=tid).count()==1


def model_pending(s):
    response=s.call('get_my_pending_proposals',{})
    assert response.headers['cache-control']=='no-store'
    return get_ok(response)


def test_model_pending_current_drafts_and_no_mutation(writes):
    s=writes
    assert model_pending(s)['proposals']==[]
    p=get_ok(s.prep([s.ordinary(),s.ordinary(name='Second draft')]))
    k=get_ok(s.prep([s.imp()]))
    move=get_ok(stage_browser_plan(s,[{'task_id':s.available,'expected_planned_date':None,'new_planned_date':s.dest}]))
    later=(datetime.fromisoformat(s.dest)+timedelta(days=3)).date().isoformat()
    review=get_ok(s.review(p['proposal_id']))
    get_ok(edit_browser(s,review,[draft_item(0,later),draft_item(1,None)]))
    before=db_snapshot(s)
    with SessionLocal() as db:
        def snapshot():
            return sorted(json.dumps({c.key:getattr(t,c.key) for c in m.McpActionProposal.__table__.columns},sort_keys=True,default=str)
                for t in db.query(m.McpActionProposal).filter_by(tenant_id=s.tenant,member_id=s.actor).all())
        proposals_before=snapshot()
    result=model_pending(s)
    assert not result['partial']
    rows={r['proposal_id']:r for r in result['proposals']}
    assert set(rows)=={p['proposal_id'],k['proposal_id'],move['proposal_id']}
    assert all(r['status']=='awaiting_confirmation' and r['created_at']<=result['as_of']<r['expires_at'] for r in rows.values())
    assert [i['planned_date'] for i in rows[p['proposal_id']]['items']]==[later,None]
    assert rows[k['proposal_id']]['items'][0]['karbon_work_id']==s.work_new
    assert rows[k['proposal_id']]['items'][0]['bank_account_id']==s.bank
    assert rows[move['proposal_id']]['items'][0]['task_id']==s.available
    assert rows[move['proposal_id']]['items'][0]['previous_planned_date'] is None
    for field in ('digest','request_id','grant_key','token_issued_at','user_id','member_id','tenant_id','bank_account_label'):
        assert '"'+field+'"' not in json.dumps(result)
    with SessionLocal() as db:assert snapshot()==proposals_before
    assert db_snapshot(s)==before
    get_ok(s.approval(p['proposal_id']))
    get_ok(edit_browser(s,get_ok(s.review(move['proposal_id'])),[]))
    with SessionLocal() as db:
        db.get(m.McpActionProposal,k['proposal_id']).expires_at=service.now()
        db.commit()
    result=model_pending(s);assert not result['partial'] and result['proposals']==[]


def test_model_pending_closed_and_authenticated(writes,monkeypatch):
    s=writes;get_ok(s.prep([s.ordinary()]))
    for args in ({'member_id':s.other},{'tenant_id':s.foreign},{'proposal_id':'mcp_'+'a'*32},{'confirm':True}):
        assert s.call('get_my_pending_proposals',args).status_code==409
    assert s.call('get_my_pending_proposals',{},headers={**s.headers,'X-MCP-Gateway':'wrong'}).status_code==401
    assert s.call('get_my_pending_proposals',{},headers={**s.headers,'Authorization':'Bearer invalid'}).status_code==401
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST')
    assert s.call('get_my_pending_proposals',{}).status_code==409
    monkeypatch.setenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST',f'{s.tenant}:{s.actor}')
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE34_ENABLED')
    assert s.call('get_my_pending_proposals',{}).status_code==403


def test_mcp_multi_template_context_and_approval_revalidation(writes):
    s=writes
    with SessionLocal() as db:
        rule=db.query(m.TenantSetting).filter_by(tenant_id=s.tenant,key=core._KARBON_TEMPLATE_RULES_KEY).one()
        rule.value=json.dumps([{'work_type':'Bookkeeping','mode':'mandatory','template_ids':[s.tpl,s.wrong_tpl]}])
        db.commit()
    ctx=s.get('get_task_creation_context',{'karbon_work_id':s.work_new})
    assert ctx['template_ids']==[s.tpl,s.wrong_tpl] and ctx['template_id'] is None and ctx['status']=='blocked'
    other=s.imp(template_task_id=s.wrong_tt,bank_account_id=None)
    selected=s.get('get_task_creation_context',{'karbon_work_id':s.work_new,'template_task_id':s.wrong_tt})
    assert selected['status']=='review' and selected['template_task']['template_task_id']==s.wrong_tt
    before=db_snapshot(s)
    assert s.prep([s.imp(),other]).status_code==409
    assert s.prep([s.imp(template_task_id=None,bank_account_id=None)]).status_code==409
    assert s.prep([s.imp(template_task_id=s.foreign_tt,bank_account_id=None)]).status_code==409
    assert db_snapshot(s)==before
    p=get_ok(s.prep([other]));assert p['items'][0]['template_task_id']==s.wrong_tt
    with SessionLocal() as db:
        rule=db.query(m.TenantSetting).filter_by(tenant_id=s.tenant,key=core._KARBON_TEMPLATE_RULES_KEY).one()
        rule.value=json.dumps([{'work_type':'Bookkeeping','mode':'mandatory','template_id':s.tpl}]);db.commit()
    assert s.approval(p['proposal_id']).status_code==409
    assert db_snapshot(s)==before


def _set_template_mapping(s,rules):
    with SessionLocal() as db:
        rule=db.query(m.TenantSetting).filter_by(tenant_id=s.tenant,key=core._KARBON_TEMPLATE_RULES_KEY).one()
        rule.value=json.dumps(rules);db.commit()


def test_mcp_ordinary_mapping_cannot_be_bypassed(writes):
    s=writes
    # Every route to identifying bookkeeping must resolve the same saved rule.
    for labels in (
        {'task_type':'Bookkeeping'},
        {'task_type':'Billable: Bookkeeping'},
        {'task_type':'Ad hoc','task_name':'Monthly BOOKKEEPING for November'},
        {'task_type':'Ad hoc','work_type':'Bookkeeping'},
        {'task_type':'Ad hoc','task_name':'Book-keeping cleanup'},
    ):
        read=s.get('get_task_creation_context',{'client_id':s.client,**labels})
        assert read['status']=='blocked' and read['template_policy']=='mandatory'
        assert read['template_ids']==[s.tpl] and read['mapped_work_type']=='Bookkeeping'
        args={**labels}
        if 'task_name' in args:args['name']=args.pop('task_name')
        assert s.prep([s.ordinary(**args)]).status_code==409
    before=db_snapshot(s)
    # A different template cannot bypass the saved lookup, even when its task name
    # and selected billing type do not contain the work type.
    assert s.prep([s.ordinary(template_task_id=s.wrong_tt,name='Review work')]).status_code==409
    assert s.prep([s.ordinary(work_type='Bookkeeping',template_task_id=s.tt)]).status_code==409
    assert db_snapshot(s)==before
    good=s.ordinary(work_type='Bookkeeping',task_type='Bookkeeping',template_task_id=s.tt,bank_account_id=s.bank)
    ctx=s.get('get_task_creation_context',{'client_id':s.client,'work_type':'Bookkeeping','template_task_id':s.tt})
    assert ctx['status']=='review' and ctx['template_task']['bank_account_required']
    p=get_ok(s.prep([good]));assert p['items'][0]['template_policy']=='mandatory'
    assert p['items'][0]['karbon_work_id'] is None and not p['items'][0]['requires_outstanding_confirmation']
    done=get_ok(s.approval(p['proposal_id']))
    with SessionLocal() as db:
        t=db.get(m.TaskInstance,done['results'][0]['task_id'])
        assert t.source_template_task_id==s.tt and t.bank_account_id==s.bank and t.status=='todo'
        assert t.period_required and t.tracks_number_label=='Bills'
        assert db.query(m.KarbonPilotTaskMapping).filter_by(task_id=t.id).count()==0


def test_purpose_based_classification_keeps_mapping_and_approval(writes):
    s=writes
    with SessionLocal() as db:
        db.add(m.TaskTypeOption(tenant_id=s.tenant,name='Payroll',is_billable=True))
        db.commit()
    activity='Process wages and other creditor payments'
    before=db_snapshot(s)
    # A payment activity deliberately classified as bookkeeping is still
    # subject to its mandatory template; no free-text bypass or auto-approval.
    assert s.prep([s.ordinary(name=activity,work_type='Bookkeeping',task_type='Bookkeeping')]).status_code==409
    assert db_snapshot(s)==before
    draft=get_ok(s.prep([dict(kind='template_setup',client_id=s.client,
                             work_type='Bookkeeping',name=activity,planned_date=s.dest)]))
    assert draft['status']=='awaiting_confirmation'
    assert draft['items'][0]['template_policy']=='mandatory'
    assert db_snapshot(s)==before
    # Genuine payroll is still valid and is not forced into bookkeeping.
    payroll=get_ok(s.prep([s.ordinary(name='Prepare monthly payslips',
                                      work_type='Payroll',task_type='Payroll')]))
    assert payroll['items'][0]['task_type']=='Payroll'
    assert db_snapshot(s)==before


def test_mcp_ordinary_multi_template_and_changed_rule(writes):
    s=writes
    _set_template_mapping(s,[{'work_type':'Bookkeeping','mode':'mandatory','template_ids':[s.tpl,s.wrong_tpl]}])
    ctx=s.get('get_task_creation_context',{'client_id':s.client,'work_type':'Bookkeeping'})
    assert ctx['template_ids']==[s.tpl,s.wrong_tpl] and ctx['status']=='blocked'
    option=s.ordinary(work_type='Bookkeeping',template_task_id=s.wrong_tt)
    p=get_ok(s.prep([option]));assert p['items'][0]['template_task_id']==s.wrong_tt
    before=db_snapshot(s)
    _set_template_mapping(s,[{'work_type':'Bookkeeping','mode':'mandatory','template_id':s.tpl}])
    assert s.approval(p['proposal_id']).status_code==409
    assert db_snapshot(s)==before


def test_mcp_ordinary_suggested_allows_custom_but_not_unmapped_template(writes):
    s=writes
    _set_template_mapping(s,[{'work_type':'Bookkeeping','mode':'suggested','template_id':s.tpl}])
    ctx=s.get('get_task_creation_context',{'client_id':s.client,'task_name':'Bookkeeping cleanup'})
    assert ctx['status']=='review' and ctx['template_policy']=='suggested'
    assert s.prep([s.ordinary(work_type='Bookkeeping',template_task_id=s.wrong_tt)]).status_code==409
    p=get_ok(s.prep([s.ordinary(name='Bookkeeping cleanup')]))
    assert p['items'][0]['template_policy']=='suggested'
    assert get_ok(s.approval(p['proposal_id']))['status']=='executed'
    p=get_ok(s.prep([s.ordinary(name='Check client documents')]))
    assert p['items'][0]['template_policy']=='unmapped'
    assert get_ok(s.approval(p['proposal_id']))['status']=='executed'


def test_mcp_ordinary_approval_rechecks_new_mandatory_rule(writes):
    s=writes
    _set_template_mapping(s,[])
    p=get_ok(s.prep([s.ordinary(name='Bookkeeping cleanup')]))
    before=db_snapshot(s)
    _set_template_mapping(s,[{'work_type':'Bookkeeping','mode':'mandatory','template_id':s.tpl}])
    assert s.approval(p['proposal_id']).status_code==409
    assert db_snapshot(s)==before


def test_mcp_ordinary_work_type_conflicts_not_silently_ignored(writes):
    s=writes
    _set_template_mapping(s,[{'work_type':'Bookkeeping','mode':'mandatory','template_id':s.tpl},
                             {'work_type':'Payroll','mode':'suggested','template_id':s.wrong_tpl}])
    ctx=s.get('get_task_creation_context',{'client_id':s.client,'work_type':'Payroll','task_type':'Bookkeeping'})
    assert ctx['status']=='blocked' and ctx['template_policy']=='blocked'
    assert ctx['classification_status']=='conflicting_mappings'
    assert s.prep([s.ordinary(work_type='Payroll',task_type='Bookkeeping',template_task_id=s.wrong_tt)]).status_code==409


def setup_request(s,p,action,**fields):
    return s.browser.post('/api/mcp/proposals/'+p['proposal_id']+'/setup/'+action,
                          headers=s.browser_headers,json={'digest':p['digest'],**fields})


def setup_item(s,**fields):
    return dict({'kind':'template_setup','client_id':s.client,'name':'Bookkeeping work',
                 'work_type':'Bookkeeping','planned_date':s.dest},**fields)


def setup_selection(s,bank):
    return {'template_task_id':s.tt,'work_role':'Accounting Associate','task_type':'Bookkeeping','bank_account_id':bank}


def test_template_setup_ordinary_browser_only_bank_and_approval(writes):
    s=writes
    before=db_snapshot(s)
    draft=get_ok(s.prep([setup_item(s)]));pid=draft['proposal_id']
    assert draft['items'][0]['operation']=='configure' and 'setup' in draft['instruction']
    assert model_pending(s)['proposals'][0]['items'][0]['operation']=='configure'
    assert s.approval(pid).status_code==409
    assert s.prep([setup_item(s)]).status_code==409
    assert db_snapshot(s)==before
    p=get_ok(s.review(pid))
    ctx=get_ok(setup_request(s,p,'context'))
    assert [t['template_id'] for t in ctx['templates']]==[s.tpl]
    assert any(a['account_id']==s.bank for a in ctx['bank_accounts'])
    assert setup_request(s,p,'complete',template_id=s.tpl,tasks=[setup_selection(s,None)]).status_code==409
    assert setup_request(s,p,'complete',template_id=s.wrong_tpl,tasks=[setup_selection(s,s.bank)]).status_code==409
    assert setup_request(s,p,'bank-account',name='New current account',confirm=False).status_code==422
    assert setup_request(s,p,'bank-account',name='IE12BANK12345678',confirm=True).status_code==409
    assert s.call('add_bank_account',{'client_id':s.client,'name':'New current account'}).status_code!=200
    assert s.browser.post('/api/mcp/proposals/'+pid+'/setup/bank-account',headers=s.headers,
                          json={'digest':p['digest'],'name':'New current account','confirm':True}).status_code!=200
    account=get_ok(setup_request(s,p,'bank-account',name='New current account',confirm=True))
    repeat=get_ok(setup_request(s,p,'bank-account',name='new current account',confirm=True))
    assert repeat['account_id']==account['account_id']
    with SessionLocal() as db:
        a=db.get(m.BankAccount,account['account_id'])
        assert a.tenant_id==s.tenant and a.client_id==s.client
    assert db_snapshot(s)==before
    ready=get_ok(setup_request(s,p,'complete',template_id=s.tpl,tasks=[setup_selection(s,account['account_id'])]))
    assert ready['expires_at']==p['expires_at'] and ready['digest']!=p['digest']
    assert ready['items'][0]['operation']=='create' and ready['items'][0]['bank_account_id']==account['account_id']
    assert setup_request(s,p,'complete',template_id=s.tpl,tasks=[setup_selection(s,s.bank)]).status_code==409
    assert db_snapshot(s)==before
    done=get_ok(s.approval(pid))
    with SessionLocal() as db:
        t=db.get(m.TaskInstance,done['results'][0]['task_id'])
        assert t.bank_account_id==account['account_id'] and t.source_template_task_id==s.tt


def test_template_setup_karbon_and_mapping_revalidation(writes):
    s=writes
    item=setup_item(s,karbon_work_id=s.work_new,expected_deadline='2026-12-14')
    p=get_ok(s.prep([item]));pid=p['proposal_id']
    p=get_ok(s.review(pid))
    assert p['items'][0]['karbon_work_id']==s.work_new and p['items'][0]['requires_outstanding_confirmation']
    assert s.prep([s.imp()]).status_code==409
    assert s.approval(pid).status_code==409
    _set_template_mapping(s,[{'work_type':'Bookkeeping','mode':'mandatory','template_id':s.wrong_tpl}])
    assert setup_request(s,p,'complete',template_id=s.tpl,tasks=[setup_selection(s,s.bank)]).status_code==409
    _set_template_mapping(s,[{'work_type':'Bookkeeping','mode':'mandatory','template_id':s.tpl}])
    p=get_ok(setup_request(s,p,'complete',template_id=s.tpl,tasks=[setup_selection(s,s.bank)]))
    assert p['items'][0]['operation']=='import'
    assert s.approval(pid,confirm_outstanding=False).status_code==409
    assert get_ok(s.approval(pid))['status']=='executed'


def test_template_setup_scope_multiple_mappings_and_drag(writes):
    s=writes
    _set_template_mapping(s,[{'work_type':'Bookkeeping','mode':'mandatory','template_ids':[s.tpl,s.wrong_tpl]}])
    assert s.prep([setup_item(s,client_id=s.restricted)]).status_code==409
    assert s.prep([setup_item(s,client_id=s.foreign_client)]).status_code==409
    assert s.prep([setup_item(s,work_type='Unknown',name='Unmapped')]).status_code==409
    p=get_ok(s.prep([setup_item(s)]));pid=p['proposal_id']
    p=get_ok(s.review(pid))
    ctx=get_ok(setup_request(s,p,'context'))
    assert {t['template_id'] for t in ctx['templates']}=={s.tpl,s.wrong_tpl}
    assert all('PRIVATE_' not in a['label'] for a in ctx['bank_accounts'])
    with SessionLocal() as db:
        restricted_bank=db.query(m.BankAccount).filter_by(tenant_id=s.tenant,client_id=s.restricted).one().id
    assert setup_request(s,p,'complete',template_id=s.tpl,tasks=[setup_selection(s,restricted_bank)]).status_code==409
    assert setup_request(s,p,'complete',template_id=s.tpl,tasks=[setup_selection(s,s.bank),setup_selection(s,s.bank)]).status_code==409
    changed=get_ok(edit_browser(s,p,[draft_item(0,None)]))['proposal']
    assert changed['items'][0]['planned_date'] is None and changed['items'][0]['operation']=='configure'
    assert setup_request(s,p,'context').status_code==409
    alt={'template_task_id':s.wrong_tt,'work_role':'Accounting Associate','task_type':'Bookkeeping'}
    ready=get_ok(setup_request(s,changed,'complete',template_id=s.wrong_tpl,tasks=[alt]))
    assert ready['items'][0]['planned_date'] is None and ready['items'][0]['template_task_id']==s.wrong_tt
    get_ok(edit_browser(s,ready,[]))
    assert model_pending(s)['proposals']==[]


def test_explicit_browser_write_policy_overrides_legacy_allowlist(writes,monkeypatch):
    from mcp_phase1_policy import member_grants
    s=writes
    def override(value):
        with SessionLocal() as db:
            row,data=member_grants(db,s.tenant)[s.actor][0]
            data['write_enabled']=value
            row.value=json.dumps(data)
            db.commit()
    monkeypatch.delenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST')
    override(True)
    assert get_ok(s.browser.get('/api/mcp/proposals/available',headers=s.browser_headers))=={'available':True}
    p=get_ok(s.prep([s.ordinary()]))
    monkeypatch.setenv('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST',f'{s.tenant}:{s.actor}')
    override(False)
    assert get_ok(s.browser.get('/api/mcp/proposals/available',headers=s.browser_headers))=={'available':False}
    assert s.prep([s.ordinary()]).status_code==409
    assert s.review(p['proposal_id']).status_code==409
    assert s.browser.post('/api/mcp/proposals/'+p['proposal_id']+'/approve',headers=s.browser_headers,json={'digest':'a'*64,'confirm':True}).status_code==409
