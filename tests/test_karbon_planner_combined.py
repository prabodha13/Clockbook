"""Combined Karbon Planner workflow: real SQLite transactions, mocked Karbon API."""
from datetime import date, datetime, timedelta
from types import SimpleNamespace
import json

import httpx
import pytest
from fastapi.testclient import TestClient

import database
import karbon_planning
import main
import models
import planner
from test_single_active_instance import _seed_user


@pytest.fixture
def kp(monkeypatch, request):
    suffix = 'combined_' + request.node.name.replace('[', '_').replace(']', '_')
    with database.SessionLocal() as db:
        db.info['skip_tenant_scope'] = True
        tenant, user, member = _seed_user(db, suffix)
        foreign, foreign_user, foreign_member = _seed_user(db, suffix + '_foreign')
        member.role = 'super_admin'
        member.timezone_name = 'UTC'
        client = models.Client(tenant_id=tenant.id, name='Verified Client', code='ABC001')
        alternate = models.Client(tenant_id=tenant.id, name='Alternate Client', code='ALT001')
        other_client = models.Client(tenant_id=foreign.id, name='Foreign Client', code='ABC001')
        template = models.Template(tenant_id=tenant.id, field='Accounting', name='Standard Bookkeeping')
        db.add_all([client, alternate, other_client, template,
                    models.Role(tenant_id=tenant.id, name='Reviewer'),
                    models.TaskTypeOption(tenant_id=tenant.id, name='Review'),
                    models.TaskTypeOption(tenant_id=tenant.id, name='Bookkeeping', is_billable=True, period_types=['monthly'], period_required=True),
                    models.Session(tenant_id=tenant.id, token='token_'+suffix, user_id=user.id, member_id=member.id, instance_id='instance', last_seen_at=datetime.utcnow()),
                    models.Session(tenant_id=foreign.id, token='foreign_'+suffix, user_id=foreign_user.id, member_id=foreign_member.id, instance_id='instance', last_seen_at=datetime.utcnow()),
                    models.TenantSetting(tenant_id=tenant.id, key=main.KARBON_PLANNER_POLICY_KEY, value=json.dumps({'enabled':True,'member_ids':[member.id],'credential_binding':'binding'}))])
        db.flush()
        bank = models.BankAccount(tenant_id=tenant.id, client_id=client.id, name='Bank')
        wrong_bank = models.BankAccount(tenant_id=tenant.id, client_id=alternate.id, name='Wrong bank')
        tt = models.TemplateTask(tenant_id=tenant.id, template_id=template.id, name='Bank reconciliation', role='Reviewer', task_type='Bookkeeping', requires_bank_account=True, period_types=['monthly'], period_required=True)
        tt2 = models.TemplateTask(tenant_id=tenant.id, template_id=template.id, name='Review purchases', role='Reviewer', task_type='Bookkeeping')
        db.add_all([bank,wrong_bank,tt,tt2]); db.commit()
        p = SimpleNamespace(tenant=tenant.id, member=member.id, email=user.email, client=client.id, alternate=alternate.id,
                            foreign=foreign.id, foreign_member=foreign_member.id, foreign_client=other_client.id,
                            template=template.id, tt=tt.id, tt2=tt2.id, bank=bank.id, wrong_bank=wrong_bank.id,
                            token='token_'+suffix, binding='binding', work='work123', calls=[])
    p.today = datetime.utcnow().date().isoformat()
    p.future = (datetime.utcnow().date()+timedelta(days=2)).isoformat()
    p.deadline = (datetime.utcnow().date()+timedelta(days=1)).isoformat()
    p.headers={'Authorization':'Bearer '+p.token,'X-ClockBook-Instance':'instance'}
    p.foreign_headers={'Authorization':'Bearer foreign_'+suffix,'X-ClockBook-Instance':'instance'}
    p.row={'WorkItemKey':p.work,'Title':'Monthly bookkeeping','ClientName':'Verified Client','ClientUserDefinedIdentifier':'ABC001',
           'ClientKey':'karbon-client','ClientType':'Organization','AssigneeEmailAddress':p.email,'PrimaryStatus':'Ready To Start',
           'StartDate':p.today,'DeadlineDate':p.deadline,'WorkType':'Bookkeeping','Description':'Do not cache this'}
    p.rows=[p.row]
    p.before_response=lambda:None
    class FakeClient:
        def __init__(self, **kwargs): assert kwargs['follow_redirects'] is False
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def get(self,url,params=None,**kwargs):
            p.calls.append((url,params))
            if url.endswith('/Users'):
                return SimpleNamespace(status_code=200,json=lambda:{'value':[{'EmailAddress':p.email,'Id':'verified-user','IsActive':True}]})
            if url.endswith('/TenantSettings'):
                return SimpleNamespace(status_code=200,raise_for_status=lambda:None,json=lambda:{'WorkStatuses':[], 'WorkTypes':[]})
            if url.endswith('/WorkItems'):
                status = params['$filter'].split("PrimaryStatus eq '")[1][:-1] if "PrimaryStatus eq '" in params['$filter'] else None
                rows=[r.copy() for r in p.rows if status is None or r.get('PrimaryStatus')==status]
                return SimpleNamespace(status_code=200,json=lambda:{'value':rows})
            assert url.startswith('https://api.karbonhq.com/v3/WorkItems/')
            key=url.rsplit('/',1)[1]
            p.before_response()
            found=next((r.copy() for r in p.rows if r['WorkItemKey']==key),None)
            return SimpleNamespace(status_code=200 if found else 404,json=lambda:found)
    fake=SimpleNamespace(Client=FakeClient,HTTPError=httpx.HTTPError)
    monkeypatch.setattr(main,'httpx',fake)
    monkeypatch.setattr(karbon_planning,'httpx',fake)
    monkeypatch.setattr(main,'_karbon_headers',lambda db:{'Authorization':'Bearer mock','AccessKey':'mock'})
    monkeypatch.setattr(main,'_karbon_planner_credential_binding',lambda db:p.binding)
    monkeypatch.setattr(main,'_enforce_rate_limit',lambda *args:None)
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ENABLED','1')
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_DYNAMIC_PUBLIC_TENANTS',p.tenant)
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ALLOWLIST',f'{p.tenant}:{p.member}')
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_TASK_CREATION_ENABLED','1')
    p.api=TestClient(main.app)
    p.base={'name':'Browser name','client_id':p.client,'owner_id':p.member,'role':'Reviewer','task_type':'Review'}
    p.template_task=dict(p.base,task_type='Bookkeeping',source_template_task_id=p.tt,bank_account_id=p.bank,period_type='monthly',period_year=2026,period_number=11)
    p.template_task2=dict(p.base,task_type='Bookkeeping',source_template_task_id=p.tt2)
    p.preview=lambda refresh=False:p.api.get(f'/api/integrations/karbon/planner-preview?refresh={str(refresh).lower()}',headers=p.headers)
    p.context=lambda:p.api.post('/api/integrations/karbon/planner-task-context',headers=p.headers,json={'work_key':p.work})
    def import_work(tasks=None,day=None,reuse=False,**overrides):
        payload={'work_key':p.work,'execution_date':day,'expected_client_id':p.client,'expected_deadline':p.row.get('DeadlineDate') or p.row.get('DueDate'),
                 'tasks':([p.base] if tasks is None else tasks),'reuse_existing':reuse}
        payload.update(overrides)
        return p.api.post('/api/integrations/karbon/planner-import',headers=p.headers,json=payload)
    p.plan=import_work
    def counts():
        with database.SessionLocal() as db:
            db.info['tenant_id']=p.tenant
            return tuple(db.query(m).count() for m in (models.TaskInstance,models.KarbonPilotTaskMapping,models.KarbonPlannerWork))
    p.counts=counts
    return p


def test_snapshot_reuses_verified_local_data_and_filters_mismatches(kp):
    kp.rows.append(dict(kp.row,WorkItemKey='wrong-assignee',AssigneeEmailAddress='someoneelse@example.com',Title='Never persist this'))
    first=kp.preview(); assert first.status_code==200,first.text
    data=first.json(); assert data['available'] and not data['cached'] and data['diagnostics']['assignment_mismatch']==1
    assert len(data['items'])==1 and data['items'][0]['client_linked']
    calls=len(kp.calls)
    second=kp.preview().json(); assert second['cached'] and len(kp.calls)==calls
    assert second['items']==data['items'] and second['diagnostics']['assignment_mismatch']==1
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        snap=db.query(models.KarbonPlannerSnapshot).one()
        assert 'Never persist this' not in json.dumps(snap.items)
        assert 'Do not cache this' not in json.dumps(snap.items)
        assert db.query(models.AuditEvent).filter_by(entity_type='KarbonPlannerSnapshot').count()==0
        snap.fetched_at=datetime.utcnow()-timedelta(seconds=301);db.commit()
    third=kp.preview().json();assert not third['cached'] and len(kp.calls)>calls
    calls=len(kp.calls);assert not kp.preview(True).json()['cached'] and len(kp.calls)>calls


def test_import_today_and_duplicate_reservation(kp):
    assert kp.preview().json()['available']
    ctx=kp.context();assert ctx.status_code==200,ctx.text
    assert not ctx.json()['reuse_existing'] and ctx.json()['client_id']==kp.client
    r=kp.plan(day=kp.today);assert r.status_code==201,r.text
    task=r.json()[0];assert task['name']==kp.row['Title'] and task['execution_date']==kp.today and not task['plan_for_later']
    assert task['status']=='todo' and task['segments']==[] and kp.counts()==(1,1,1)
    board=kp.api.get('/api/planner',headers=kp.headers).json()
    group=next(w for w in board['work_items'] if w['source']=='karbon')
    assert group['due_date']==kp.deadline and group['tasks'][0]['task_id']==task['id']
    cached=kp.preview().json();assert cached['cached'] and cached['items'][0]['already_planned'] and cached['items'][0]['already_linked']
    assert kp.plan(day=kp.today).status_code==409 and kp.counts()==(1,1,1)


def test_missing_deadline_is_not_invented(kp):
    kp.row['DeadlineDate']=None;kp.row['StartDate']=None
    r=kp.plan();assert r.status_code==201,r.text
    t=r.json()[0];assert t['execution_date'] is None and t['plan_for_later']
    board=kp.api.get('/api/planner',headers=kp.headers).json()
    w=next(w for w in board['work_items'] if w['source']=='karbon')
    assert w['due_date'] is None and w['planned_date'] is None and w['period_start'] is None


def test_templates_group_and_preserve_period_and_deadline(kp):
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        db.add(models.TenantSetting(tenant_id=kp.tenant,key=main._KARBON_TEMPLATE_RULES_KEY,value=json.dumps([{'work_type':'Bookkeeping','mode':'mandatory','template_id':kp.template}])));db.commit()
    context=kp.context();assert context.status_code==200,context.text
    assert context.json()['template_policy']['mode']=='mandatory'
    assert kp.plan([kp.base],day=kp.future).status_code==400
    r=kp.plan([kp.template_task,kp.template_task2],day=kp.future);assert r.status_code==201,r.text
    tasks=r.json();assert len(tasks)==2 and all(t['execution_date']==kp.future for t in tasks)
    assert tasks[0]['bank_account_id']==kp.bank and tasks[0]['period_type']=='monthly' and tasks[0]['period_number']==11
    group=next(w for w in kp.api.get('/api/planner',headers=kp.headers).json()['work_items'] if w['source']=='karbon')
    assert group['due_date']==kp.deadline and {t['task_id'] for t in group['tasks']}=={t['id'] for t in tasks}
    assert kp.counts()==(2,2,1)


@pytest.mark.parametrize('overrides',[
    {'bank_account_id':None}, {'bank_account_id':'foreign-bank'}, {'role':'missing-role'},
    {'period_number':13}, {'owner_id':'other-employee'}, {'source_calendar_event_id':'fake'}])
def test_invalid_template_batch_rolls_back_everything(kp,overrides):
    bad=dict(kp.template_task,**overrides)
    r=kp.plan([kp.template_task2,bad],day=kp.today)
    assert r.status_code==400,r.text
    assert kp.counts()==(0,0,0)


def test_live_assignment_and_status_checked_before_import(kp):
    assert kp.preview().json()['available']
    kp.row['AssigneeEmailAddress']='new-owner@example.com'
    assert kp.plan(day=kp.today).status_code==403
    kp.row['AssigneeEmailAddress']=kp.email;kp.row['PrimaryStatus']='Completed'
    assert kp.plan(day=kp.today).status_code==403 and kp.counts()==(0,0,0)


def test_deadline_and_client_tampering_rejected(kp):
    assert kp.plan(expected_client_id=kp.alternate).status_code==409
    assert kp.plan(expected_deadline=kp.future).status_code==409
    assert kp.plan(day=(datetime.utcnow().date()-timedelta(days=1)).isoformat()).status_code==400
    assert kp.plan([dict(kp.base,client_id=kp.foreign_client)]).status_code==400
    assert kp.counts()==(0,0,0)


def test_link_during_planning_and_resolve_from_snapshot(kp):
    kp.row['ClientUserDefinedIdentifier']='MISSING';kp.row['ClientName']='Different name'
    preview=kp.preview().json();row=preview['items'][0];assert not row['client_linked']
    assert kp.context().status_code==409
    assert kp.api.post('/api/integrations/karbon/planner-client-link',headers=kp.headers,json={'work_key':kp.work,'client_id':kp.client,'client_identity':'0'*64}).status_code==409
    linked=kp.api.post('/api/integrations/karbon/planner-client-link',headers=kp.headers,json={'work_key':kp.work,'client_id':kp.client,'client_identity':row['client_identity']})
    assert linked.status_code==200,linked.text
    calls=len(kp.calls);preview=kp.preview().json();assert preview['cached'] and preview['items'][0]['client_id']==kp.client and len(kp.calls)==calls
    assert kp.plan(day=kp.future).status_code==201


def test_reuse_triage_tasks_moves_only_queued_work(kp):
    r=kp.api.post('/api/auth/karbon-pilot-create-tasks',headers=kp.headers,json={'work_key':kp.work,'tasks':[kp.template_task,kp.template_task2]})
    assert r.status_code==201,r.text
    original=r.json(); first,second=original
    started=kp.api.post(f"/api/tasks/{first['id']}/start",headers=kp.headers,json={})
    assert started.status_code==200,started.text
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        old_segments=json.loads(json.dumps(db.get(models.TaskInstance,first['id']).segments))
    ctx=kp.context();assert ctx.status_code==200,ctx.text;assert ctx.json()['reuse_existing']
    r=kp.plan([],day=kp.future,reuse=True);assert r.status_code==201,r.text
    assert [t['id'] for t in r.json()]==[second['id']]
    assert r.json()[0]['execution_date']==kp.future
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        a=db.get(models.TaskInstance,first['id'])
        assert a.status=='running' and a.segments==old_segments and a.execution_date is None
        assert db.query(models.KarbonPlannerWork).one().task_links
    assert kp.counts()==(2,2,1)


def test_policy_revocation_invalidates_cached_preview_and_import(kp):
    assert kp.preview().json()['available']
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        policy=db.query(models.TenantSetting).filter_by(key=main.KARBON_PLANNER_POLICY_KEY).one()
        policy.value=json.dumps({'enabled':False,'member_ids':[],'credential_binding':''});db.commit()
    assert not kp.preview().json()['available']
    assert kp.plan(day=kp.today).status_code==403
    assert kp.counts()==(0,0,0)


def test_cached_client_access_is_rechecked(kp):
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        db.get(models.Member,kp.member).role='member';db.commit()
    assert kp.preview().json()['items']
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        pod=models.Pod(tenant_id=kp.tenant,name='Restricted');db.add(pod);db.flush();db.get(models.Client,kp.client).pod_id=pod.id;db.commit()
    assert kp.preview().json()['items']==[]
    assert kp.plan().status_code==403 and kp.counts()==(0,0,0)


def test_cross_tenant_cannot_see_imported_work(kp):
    assert kp.plan(day=kp.today).status_code==201
    foreign=kp.api.get('/api/planner',headers=kp.foreign_headers)
    assert foreign.status_code==200,foreign.text
    assert not any(w.get('source')=='karbon' for w in foreign.json()['work_items'])
    assert kp.api.post('/api/integrations/karbon/planner-import',headers=kp.foreign_headers,json={'work_key':kp.work,'execution_date':kp.today,'expected_client_id':kp.client,'expected_deadline':kp.deadline,'tasks':[kp.base]}).status_code==403


def test_native_automation_switch_stops_and_resumes_releases(kp):
    native={'name':'Synthetic schedule','client_id':kp.client,'start_date':kp.today,'frequency':'once','past_policy':'catch_up','due_days':1,
            'slots':[{'name':'Review work','owner_id':kp.member,'role':'Reviewer','task_type':'Review'}]}
    r=kp.api.post('/api/planner',headers=kp.headers,json=native);assert r.status_code==201,r.text
    sid=r.json()['id']
    view=kp.api.get('/api/integrations/karbon/planner-settings',headers=kp.headers).json();assert view['native_automations_enabled'] is True
    updated=kp.api.put('/api/integrations/karbon/planner-settings',headers=kp.headers,json={'enabled':True,'member_ids':[kp.member],'version':view['version'],'native_automations_enabled':False})
    assert updated.status_code==200,updated.text; assert updated.json()['native_automations_enabled'] is False
    assert kp.api.post('/api/planner',headers=kp.headers,json=native).status_code==409
    planner.run_due(main)
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        assert db.get(models.PlannerSchedule,sid).state=='active'
        assert db.query(models.TaskInstance).count()==0
    assert kp.api.get('/api/planner?include_work=false',headers=kp.headers).json()['native_automations_enabled'] is False
    enabled=kp.api.put('/api/integrations/karbon/planner-settings',headers=kp.headers,json={'enabled':True,'member_ids':[kp.member],'version':updated.json()['version'],'native_automations_enabled':True})
    assert enabled.status_code==200,enabled.text
    planner.run_due(main)
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        assert db.query(models.TaskInstance).count()==1 and db.get(models.PlannerSchedule,sid).state=='ended'


def test_deferred_template_period_required_individually_at_completion(kp):
    deferred = dict(kp.template_task, period_type=None, period_year=None, period_number=None)
    r = kp.plan([deferred, kp.template_task2], day=kp.today)
    assert r.status_code == 201, r.text
    required, optional = r.json()
    assert required['period_required'] and required['period_type'] is None
    assert not optional['period_required']
    url = f"/api/tasks/{required['id']}/submit"
    assert kp.api.post(url, headers=kp.headers, json={'note':'Done'}).status_code == 400
    r = kp.api.post(url, headers=kp.headers, json={'note':'Done','period_type':'monthly','period_year':2026,'period_number':11})
    assert r.status_code == 200, r.text
    assert r.json()['period_number'] == 11
    r = kp.api.post(f"/api/tasks/{optional['id']}/submit", headers=kp.headers, json={'note':'Done'})
    assert r.status_code == 200, r.text


def test_deferred_custom_period_required_at_completion(kp):
    r = kp.plan([dict(kp.base, task_type='Bookkeeping')], day=kp.today)
    assert r.status_code == 201, r.text
    task = r.json()[0]
    assert task['period_required'] and task['period_type'] is None
    url = f"/api/tasks/{task['id']}/submit"
    assert kp.api.post(url, headers=kp.headers, json={'note':'Done'}).status_code == 400
    r = kp.api.post(url, headers=kp.headers, json={'note':'Done','period_type':'monthly','period_year':2026,'period_number':12})
    assert r.status_code == 200, r.text


def test_multiple_mapped_templates_planner_import_chooses_one(kp):
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        cleanup=models.Template(name='Bookkeeping Cleanup',field='Accounting')
        wrong=models.Template(name='Unmapped',field='Accounting')
        db.add_all([cleanup,wrong]);db.flush()
        c=models.TemplateTask(template_id=cleanup.id,name='Cleanup review',role='Reviewer',task_type='Review')
        w=models.TemplateTask(template_id=wrong.id,name='Unmapped review',role='Reviewer',task_type='Review')
        db.add_all([c,w]);db.flush()
        ids=[kp.template,cleanup.id];cleanup_id,wrong_id=c.id,w.id
        db.add(models.TenantSetting(tenant_id=kp.tenant,key=main._KARBON_TEMPLATE_RULES_KEY,value=json.dumps([{'work_type':'Bookkeeping','mode':'mandatory','template_ids':ids}])));db.commit()
    ctx=kp.context().json()['template_policy'];assert ctx['template_ids']==ids and ctx['template_id'] is None
    cleanup=dict(kp.base,source_template_task_id=cleanup_id)
    assert kp.plan([dict(kp.base,source_template_task_id=wrong_id)],day=kp.future).status_code==400
    assert kp.plan([kp.template_task2,cleanup],day=kp.future).status_code==400
    assert kp.plan([kp.base],day=kp.future).status_code==400
    assert kp.counts()==(0,0,0)
    r=kp.plan([cleanup],day=kp.future);assert r.status_code==201,r.text
    assert r.json()[0]['source_template_task_id']==cleanup_id
    assert kp.counts()==(1,1,1)
