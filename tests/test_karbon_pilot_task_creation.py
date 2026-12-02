"""Pilot task writes: synthetic tenants/work items, no real credentials or network."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from types import SimpleNamespace
from threading import Barrier
import os

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy import inspect

import database
import main
import models
from test_single_active_instance import _seed_user


@pytest.fixture
def pilot(monkeypatch, request):
    suffix = 'write_' + request.node.name.replace('[', '_').replace(']', '_')
    with database.SessionLocal() as db:
        db.info['skip_tenant_scope'] = True
        tenant, user, member = _seed_user(db, suffix)
        other, other_user, other_member = _seed_user(db, suffix + '_other')
        client = models.Client(tenant_id=tenant.id, name='Synthetic Client', code='ABC001')
        alternate = models.Client(tenant_id=tenant.id, name='Synthetic Alternate', code='ALT001')
        other_client = models.Client(tenant_id=other.id, name='Foreign Client', code='ABC001')
        template = models.Template(tenant_id=tenant.id, field='Accounting', name='Synthetic Bookkeeping')
        foreign_template = models.Template(tenant_id=other.id, field='Accounting', name='Foreign Template')
        db.add_all([client, alternate, other_client, template, foreign_template,
                    models.Role(tenant_id=tenant.id, name='Reviewer'),
                    models.TaskTypeOption(tenant_id=tenant.id, name='Bookkeeping', is_billable=True,
                                          period_types=['monthly'], period_required=True),
                    models.TaskTypeOption(tenant_id=tenant.id, name='Review'),
                    models.Session(tenant_id=tenant.id, token='token_' + suffix, user_id=user.id,
                                   member_id=member.id, instance_id='pilot-instance', last_seen_at=datetime.utcnow()),
                    models.Session(tenant_id=other.id, token='foreign_' + suffix, user_id=other_user.id,
                                   member_id=other_member.id, instance_id='pilot-instance', last_seen_at=datetime.utcnow())])
        db.flush()
        bank = models.BankAccount(tenant_id=tenant.id, client_id=client.id, name='Test Bank')
        wrong_bank = models.BankAccount(tenant_id=tenant.id, client_id=alternate.id, name='Wrong Bank')
        tt = models.TemplateTask(tenant_id=tenant.id, template_id=template.id, name='Bank reconciliation',
                                 role='Reviewer', task_type='Bookkeeping', requires_bank_account=True,
                                 tracks_number_label='Transactions', period_types=['monthly'], period_required=True)
        tt2 = models.TemplateTask(tenant_id=tenant.id, template_id=template.id, name='Review purchases',
                                  role='Reviewer', task_type='Bookkeeping', tracks_number_label='Invoices')
        foreign_tt = models.TemplateTask(tenant_id=other.id, template_id=foreign_template.id, name='Foreign subtask')
        db.add_all([bank, wrong_bank, tt, tt2, foreign_tt]); db.commit()
        p = SimpleNamespace(tenant=tenant.id, member=member.id, client=client.id, alternate=alternate.id,
                            other_tenant=other.id, other_member=other_member.id, other_client=other_client.id,
                            token='token_'+suffix, other_token='foreign_'+suffix, bank=bank.id,
                            wrong_bank=wrong_bank.id, tt=tt.id, tt2=tt2.id, foreign_tt=foreign_tt.id,
                            pair=f'{tenant.id}:{member.id}', calls=[], work='TestWork123')
    p.headers = {'Authorization':'Bearer '+p.token, 'X-ClockBook-Instance':'pilot-instance'}
    p.row = {'WorkItemKey':p.work,'Title':'Synthetic bookkeeping','ClientName':'Synthetic Client',
             'ClientUserDefinedIdentifier':'ABC001','Description':'Not returned'}
    p.before_response = lambda: None
    class MockClient:
        def __init__(self, **kwargs):
            assert kwargs['follow_redirects'] is False
            assert kwargs['timeout'] == 5.0
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def get(self, url):
            p.calls.append(url)
            assert url == 'https://api.karbonhq.com/v3/WorkItems/' + p.work
            p.before_response()
            return SimpleNamespace(status_code=200, json=lambda:p.row.copy())
    monkeypatch.setattr(main, 'httpx', SimpleNamespace(Client=MockClient, HTTPError=httpx.HTTPError))
    monkeypatch.setattr(main, '_karbon_headers', lambda db: {'Authorization':'Bearer synthetic','AccessKey':'synthetic'})
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ENABLED','1')
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ALLOWLIST',p.pair)
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_WORK_ALLOWLIST',p.pair+':'+p.work)
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_TASK_CREATION_ENABLED','1')
    # The existing rate limiter is independently tested below. Keep other test
    # cases deterministic across a fixed-window boundary and high request counts.
    if request.node.name != 'test_pilot_respects_rate_limit':
        monkeypatch.setattr(main, '_enforce_rate_limit', lambda *args: None)
    p.base = {'name':'Untrusted name','client_id':p.client,'role':'Reviewer','task_type':'Bookkeeping','owner_id':p.member}
    p.template = dict(p.base, source_template_task_id=p.tt, bank_account_id=p.bank,
                      period_type='monthly',period_year=2026,period_number=11)
    p.api = TestClient(main.app)
    p.create = lambda tasks, **kw: p.api.post('/api/auth/karbon-pilot-create-tasks',
                  headers=kw.get('headers',p.headers),json={'work_key':kw.get('work',p.work),'tasks':tasks, **({'mapping_revision':kw['revision']} if 'revision' in kw else {})})
    p.context = lambda: p.api.post('/api/auth/karbon-pilot-task-context',headers=p.headers,json={'work_key':p.work})
    def counts():
        with database.SessionLocal() as db:
            db.info['tenant_id'] = p.tenant
            return db.query(models.TaskInstance).count(), db.query(models.KarbonPilotTaskMapping).count()
    p.counts = counts
    return p


def test_pilot_write_switch_is_independent_and_default_off(pilot, monkeypatch):
    monkeypatch.delenv('CLOCKBOOK_KARBON_PILOT_TASK_CREATION_ENABLED')
    context=pilot.context().json()['task_context']; assert context.pop('mapping_revision')
    assert context.pop('template_policy')['mode'] == 'unmapped'
    assert context.pop('setup_allowed') is False
    assert context == {'writable':False,'mapped_tasks':[],'mapping_blocked':False}
    assert pilot.create([pilot.base]).status_code == 403
    assert pilot.counts() == (0,0)
    # Ordinary create remains available regardless of the pilot write switch.
    ordinary = pilot.api.post('/api/tasks',headers=pilot.headers,json=pilot.base)
    assert ordinary.status_code == 201, ordinary.text
    assert ordinary.json()['name'] == 'Untrusted name'
    assert pilot.counts() == (1,0)


def test_custom_mapping_is_authoritative_and_reused(pilot):
    assert pilot.context().json()['task_context']['writable'] is True
    res = pilot.create([pilot.base]); assert res.status_code == 201, res.text
    task = res.json()[0]
    assert task['name'] == 'Synthetic bookkeeping'
    assert task['client_id'] == pilot.client and task['owner_id'] == pilot.member
    assert task['status'] == 'todo' and task['segments'] == []
    assert task['period_types'] == ['monthly'] and task['period_required'] is True
    assert pilot.context().json()['task_context']['mapped_tasks'] == [{'id':task['id'],'name':task['name'],'status':'todo'}]
    assert pilot.create([dict(pilot.base,name='Renamed attempt')]).status_code == 409
    # Authoritative normal timer endpoints still control the task; no extension timer API.
    started = pilot.api.post(f"/api/tasks/{task['id']}/start",headers=pilot.headers,json={})
    assert started.status_code == 200, started.text
    assert started.json()['status'] == 'running'
    assert pilot.context().json()['task_context']['mapped_tasks'][0]['status'] == 'running'
    paused = pilot.api.post(f"/api/tasks/{task['id']}/pause",headers=pilot.headers,json={})
    assert paused.status_code == 200 and paused.json()['status'] == 'paused', paused.text
    resumed = pilot.api.post(f"/api/tasks/{task['id']}/start",headers=pilot.headers,json={})
    assert resumed.status_code == 200 and resumed.json()['status'] == 'running', resumed.text
    assert pilot.counts() == (1,1)
    with database.SessionLocal() as db:
        db.info['tenant_id'] = pilot.tenant
        mapping = db.query(models.KarbonPilotTaskMapping).one()
        assert (mapping.member_id,mapping.work_key,mapping.task_id,mapping.client_id) == (pilot.member,pilot.work,task['id'],pilot.client)
        assert db.query(models.AuditEvent).filter_by(entity_type='KarbonPilotTaskMapping',action='create').count() == 1


def test_template_preserves_subtasks_and_metrics(pilot):
    second = dict(pilot.base, source_template_task_id=pilot.tt2)
    res = pilot.create([pilot.template,second]); assert res.status_code == 201, res.text
    tasks = res.json(); assert [t['name'] for t in tasks] == ['Bank reconciliation','Review purchases']
    bank, purchases = tasks
    assert bank['tracks_number_label'] == 'Transactions' and bank['bank_account_id'] == pilot.bank
    assert bank['period_type'] == 'monthly' and bank['period_number'] == 11 and bank['period_required'] is True
    assert purchases['tracks_number_label'] == 'Invoices'
    assert pilot.api.post(f"/api/tasks/{bank['id']}/start",headers=pilot.headers,json={}).status_code == 400
    r = pilot.api.post(f"/api/tasks/{bank['id']}/start",headers=pilot.headers,json={'start_count':100})
    assert r.status_code == 200 and r.json()['start_count'] == 100, r.text
    r = pilot.api.post(f"/api/tasks/{purchases['id']}/start",headers=pilot.headers,json={'start_count':50})
    assert r.status_code == 200, r.text
    mapped = {t['name']:t['status'] for t in pilot.context().json()['task_context']['mapped_tasks']}
    assert mapped == {'Bank reconciliation':'paused','Review purchases':'running'}
    assert pilot.create([pilot.template]).status_code == 409
    assert pilot.counts() == (2,2)


@pytest.mark.parametrize('change', [
    {'bank_account_id':None}, {'role':'Invalid role'}, {'task_type':'Invalid type'},
    {'period_number':13}, {'source_calendar_event_id':'fake-calendar-event'},
])
def test_invalid_template_batch_rolls_back(pilot, change):
    good = dict(pilot.base, source_template_task_id=pilot.tt2)
    bad = dict(pilot.template, **change)
    r = pilot.create([good,bad]); assert r.status_code == 400, r.text
    assert pilot.counts() == (0,0)
    with database.SessionLocal() as db:
        db.info['tenant_id'] = pilot.tenant
        assert db.query(models.AuditEvent).filter(models.AuditEvent.entity_type.in_(['TaskInstance','KarbonPilotTaskMapping'])).count() == 0


@pytest.mark.parametrize('case',['other_client','same_tenant_wrong_client','other_owner','foreign_template','wrong_bank','unknown_work','wrong_instance','other_account','stale','conflict','missing_code','disabled','revoked','revoked_after_lookup','work_removed_after_lookup','duplicate_batch'])
def test_pilot_rejects_unapproved_or_invalid_writes(pilot,monkeypatch,case):
    tasks=[pilot.base.copy()]; kwargs={}; expected=400
    if case=='other_client': tasks[0]['client_id']=pilot.other_client
    elif case=='same_tenant_wrong_client': tasks[0]['client_id']=pilot.alternate
    elif case=='other_owner': tasks[0]['owner_id']=pilot.other_member
    elif case=='foreign_template': tasks[0]['source_template_task_id']=pilot.foreign_tt
    elif case=='wrong_bank': tasks=[dict(pilot.template,bank_account_id=pilot.wrong_bank)]
    elif case=='unknown_work': kwargs['work']='Unapproved'; expected=403
    elif case=='wrong_instance': kwargs['headers']=dict(pilot.headers,**{'X-ClockBook-Instance':'wrong'}); expected=401
    elif case=='other_account': kwargs['headers']=dict(pilot.headers,Authorization='Bearer '+pilot.other_token); expected=403
    elif case=='stale':
        with database.SessionLocal() as db:
            db.get(models.Session,pilot.token).last_seen_at=datetime.utcnow()-timedelta(seconds=90); db.commit()
        expected=403
    elif case=='conflict': pilot.row['ClientName']='Conflicting name'; expected=409
    elif case=='missing_code': pilot.row['ClientUserDefinedIdentifier']=None; expected=409
    elif case=='disabled': monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ENABLED','0'); expected=403
    elif case in ('revoked','revoked_after_lookup'):
        def revoke():
            with database.SessionLocal() as db:
                db.delete(db.get(models.Session,pilot.token));db.commit()
        if case=='revoked': revoke(); expected=401
        else: pilot.before_response=revoke; expected=403
    elif case=='work_removed_after_lookup':
        pilot.before_response=lambda:monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_WORK_ALLOWLIST',''); expected=403
    elif case=='duplicate_batch': tasks=[pilot.base,pilot.base.copy()]; expected=409
    r=pilot.create(tasks,**kwargs); assert r.status_code==expected, r.text
    assert pilot.counts()==(0,0)
    with database.SessionLocal() as db:
        db.info['tenant_id']=pilot.other_tenant
        assert db.query(models.TaskInstance).count()==0
        assert db.query(models.KarbonPilotTaskMapping).count()==0


def test_deleted_mapping_can_create_fresh_generation(pilot):
    created=pilot.create([pilot.base]); assert created.status_code==201, created.text
    task_id=created.json()[0]['id']
    running=pilot.api.post('/api/tasks/'+task_id+'/start',headers=pilot.headers,json={})
    assert running.status_code==200 and running.json()['status']=='running', running.text
    stale=_fresh_revision(pilot)
    r=pilot.api.delete('/api/tasks/'+task_id,headers=pilot.headers); assert r.status_code==204, r.text
    assert pilot.counts()==(0,1)
    context=pilot.context().json()['task_context']
    assert context['writable'] and not context['mapping_blocked'] and context['mapped_tasks']==[]
    assert context['mapping_revision'] != stale
    assert pilot.create([pilot.base],revision=stale).status_code==409
    assert pilot.create([pilot.base]).status_code==409
    successor=pilot.create([pilot.base],revision=context['mapping_revision']); assert successor.status_code==201, successor.text
    assert successor.json()[0]['id'] != task_id
    assert pilot.create([pilot.base],revision=_fresh_revision(pilot)).status_code==409
    assert pilot.counts()==(1,2)


def test_missing_task_without_deletion_audit_remains_blocked(pilot):
    created=pilot.create([pilot.base]); assert created.status_code==201, created.text
    task_id=created.json()[0]['id']
    with database.SessionLocal() as db:
        db.info['tenant_id']=pilot.tenant
        db.query(models.TaskInstance).filter_by(id=task_id).delete(synchronize_session=False)
        db.commit()
    assert pilot.context().json()['task_context']['mapping_blocked'] is True
    assert pilot.create([pilot.base]).status_code==409


def test_deleted_task_with_mismatched_audit_owner_remains_blocked(pilot):
    created=pilot.create([pilot.base]); assert created.status_code==201, created.text
    task_id=created.json()[0]['id']
    assert pilot.api.delete('/api/tasks/'+task_id,headers=pilot.headers).status_code==204
    with database.SessionLocal() as db:
        db.info['tenant_id']=pilot.tenant
        db.info['allow_audit_maintenance']=True
        audit=db.query(models.AuditEvent).filter_by(entity_id=task_id,action='delete',entity_type='TaskInstance').one()
        audit.changes=dict(audit.changes,owner_id=pilot.other_member)
        db.commit()
    assert pilot.context().json()['task_context']['mapping_blocked'] is True
    assert pilot.create([pilot.base]).status_code==409


def test_pilot_database_unique_constraint(pilot):
    res=pilot.create([pilot.base]); assert res.status_code==201, res.text
    with database.SessionLocal() as db:
        db.info['tenant_id']=pilot.tenant
        existing=db.query(models.KarbonPilotTaskMapping).one()
        db.add(models.KarbonPilotTaskMapping(tenant_id=pilot.tenant,member_id=pilot.member,
            work_key=pilot.work,slot=existing.slot,task_id='different-task',client_id=pilot.client))
        with pytest.raises(IntegrityError): db.commit()
        db.rollback()
    assert pilot.counts()==(1,1)


def test_concurrent_pilot_requests_cannot_create_duplicate(pilot):
    barrier=Barrier(2)
    pilot.before_response=lambda:barrier.wait(timeout=10)
    def attempt(_):
        return pilot.create([pilot.base]).status_code
    with ThreadPoolExecutor(max_workers=2) as ex:
        results=list(ex.map(attempt,range(2)))
    assert sorted(results)==[201,409],results
    assert pilot.counts()==(1,1)


def test_pilot_respects_rate_limit(pilot, monkeypatch):
    # Freeze the fixed-window clock so the test cannot cross a minute boundary.
    fixed = datetime.utcnow()
    class FixedDatetime(datetime):
        @classmethod
        def utcnow(cls):
            return fixed
    monkeypatch.setattr(main, 'datetime', FixedDatetime)
    path = '/api/auth/karbon-pilot-availability'
    for _ in range(6):
        assert pilot.api.get(path, headers=pilot.headers).status_code == 200
    assert pilot.api.get(path, headers=pilot.headers).status_code == 429
    # Exhausting availability must not exhaust work context or creation.
    for _ in range(11):
        r = pilot.context(); assert r.status_code == 200 and r.json()['available'], r.text
    r = pilot.create([pilot.base]); assert r.status_code == 201, r.text
    assert pilot.counts() == (1, 1)
    # Work requests remain bounded, including creation; no upstream calls after limit.
    r = pilot.context(); assert r.status_code == 429, r.text
    assert int(r.headers['Retry-After']) > 0
    assert pilot.create([pilot.base]).status_code == 429
    assert len(pilot.calls) == 12
    assert pilot.counts() == (1, 1)


def test_additive_mapping_migration_preserves_existing_tasks(tmp_path, monkeypatch):
    import asyncio
    import importlib.util
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import sessionmaker
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from pathlib import Path
    engine=create_engine('sqlite:///'+str(tmp_path/'preexisting.db'))
    mapping=models.KarbonPilotTaskMapping.__table__
    models.Base.metadata.create_all(engine,tables=[t for t in models.Base.metadata.sorted_tables if t is not mapping])
    Local=sessionmaker(bind=engine,autoflush=False)
    with Local() as db:
        tenant=models.Tenant(id='synthetic_legacy',name='Legacy',slug='synthetic_legacy')
        client=models.Client(id='legacy_client',tenant_id=tenant.id,name='Existing client',code='LEG')
        db.add_all([tenant,client]); db.flush()
        db.add(models.TaskInstance(id='legacy_task',tenant_id=tenant.id,client_id=client.id,client_name=client.name,name='Existing task',status='paused',segments=[]));db.commit()
    # Exercise the actual additive startup logic in a separate local database,
    # without using the main test DB or any production connection.
    monkeypatch.setattr(main,'engine',engine)
    def local_db():
        db=Local()
        try: yield db
        finally: db.close()
    monkeypatch.setattr(main,'get_db',local_db)
    async def start_twice():
        for _ in range(2):
            async with main.lifespan(main.app):
                assert mapping.name in inspect(engine).get_table_names()
    asyncio.run(start_twice())
    with Local() as db:
        existing=db.get(models.TaskInstance,'legacy_task')
        assert (existing.name,existing.status,existing.segments)==('Existing task','paused',[])
    # The reviewed Alembic migration is compatible with both a preexisting
    # table (startup-created) and a schema not yet containing the new table.
    spec=importlib.util.spec_from_file_location('mapping_migration',Path(__file__).resolve().parents[1]/'alembic/versions/0011_karbon_pilot_task_mapping.py')
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    with engine.begin() as connection:
        with Operations.context(MigrationContext.configure(connection)):
            mod.upgrade()
            mod.downgrade()
            mod.upgrade()
        uniques={c['name'] for c in inspect(connection).get_unique_constraints(mapping.name)}
        assert uniques=={'uq_karbon_pilot_work_slot','uq_karbon_pilot_task'}
        assert connection.execute(text("SELECT name FROM tasks WHERE id='legacy_task'")).scalar_one()=='Existing task'
        assert 'ix_karbon_pilot_task_mappings_tenant_id' in {i['name'] for i in inspect(connection).get_indexes(mapping.name)}
    engine.dispose()


def _submit_pilot_task(pilot, task_id, **fields):
    payload = {'period_type':'monthly','period_year':2026,'period_number':11,**fields}
    result = pilot.api.post(f'/api/tasks/{task_id}/submit',headers=pilot.headers,json=payload)
    assert result.status_code == 200, result.text
    assert result.json()['status'] == 'submitted'
    return result.json()


def _fresh_revision(pilot):
    return pilot.context().json()['task_context']['mapping_revision']


def test_same_work_item_can_create_after_submission_without_reopening_history(pilot):
    first = pilot.create([pilot.base]); assert first.status_code == 201, first.text
    first_id = first.json()[0]['id']
    # Age the unfinished task; dates do not release an active mapping.
    with database.SessionLocal() as db:
        db.info['tenant_id'] = pilot.tenant
        db.get(models.TaskInstance,first_id).created_at = datetime.utcnow() - timedelta(days=2)
        db.commit()
    assert pilot.create([pilot.base]).status_code == 409
    submitted = _submit_pilot_task(pilot, first_id, note='Historical note')
    assert pilot.context().json()['task_context']['mapped_tasks'][0]['status'] == 'submitted'
    assert pilot.context().json()['task_context']['writable'] is True
    assert pilot.create([pilot.base]).status_code == 409  # older/stale pilot cannot create a successor
    second = pilot.create([pilot.base], revision=_fresh_revision(pilot)); assert second.status_code == 201, second.text
    second_id = second.json()[0]['id']; assert second_id != first_id
    assert pilot.create([pilot.base]).status_code == 409
    _submit_pilot_task(pilot, second_id)
    third = pilot.create([pilot.base], revision=_fresh_revision(pilot)); assert third.status_code == 201, third.text
    assert len({first_id,second_id,third.json()[0]['id']}) == 3
    assert pilot.create([pilot.base]).status_code == 409
    assert pilot.counts() == (3,3)
    with database.SessionLocal() as db:
        db.info['tenant_id'] = pilot.tenant
        old = db.get(models.TaskInstance,first_id)
        assert old.status == 'submitted' and old.note == 'Historical note'
        assert old.submitted_at.isoformat()+'Z' == submitted['submitted_at']
        assert old.segments == submitted['segments']
        slots = {m.slot for m in db.query(models.KarbonPilotTaskMapping).all()}
        root = next(s for s in slots if '|cycle|' not in s)
        assert slots == {root,root+'|cycle|2',root+'|cycle|3'}


def test_template_successor_does_not_release_other_unfinished_subtask(pilot):
    other = dict(pilot.base,source_template_task_id=pilot.tt2)
    initial = pilot.create([pilot.template,other]); assert initial.status_code == 201, initial.text
    bank_id, other_id = [t['id'] for t in initial.json()]
    _submit_pilot_task(pilot, bank_id, end_count=10)
    assert pilot.create([other]).status_code == 409
    successor = pilot.create([pilot.template], revision=_fresh_revision(pilot)); assert successor.status_code == 201, successor.text
    assert successor.json()[0]['tracks_number_label'] == 'Transactions'
    assert successor.json()[0]['bank_account_id'] == pilot.bank
    assert pilot.create([pilot.template]).status_code == 409
    assert pilot.counts() == (3,3)


def test_concurrent_successors_after_submission_are_unique(pilot):
    first = pilot.create([pilot.base]); assert first.status_code == 201, first.text
    _submit_pilot_task(pilot, first.json()[0]['id'])
    revision=_fresh_revision(pilot)
    barrier=Barrier(2)
    pilot.before_response=lambda:barrier.wait(timeout=10)
    with ThreadPoolExecutor(max_workers=2) as ex:
        results=list(ex.map(lambda _: pilot.create([pilot.base], revision=revision).status_code,range(2)))
    assert sorted(results)==[201,409],results
    assert pilot.counts()==(2,2)


def test_deleted_successor_allows_new_generation(pilot):
    first = pilot.create([pilot.base]); assert first.status_code == 201, first.text
    _submit_pilot_task(pilot, first.json()[0]['id'])
    successor = pilot.create([pilot.base], revision=_fresh_revision(pilot)); assert successor.status_code == 201, successor.text
    assert pilot.api.delete('/api/tasks/'+successor.json()[0]['id'],headers=pilot.headers).status_code == 204
    assert pilot.context().json()['task_context']['mapping_blocked'] is False
    third = pilot.create([pilot.base], revision=_fresh_revision(pilot)); assert third.status_code==201, third.text
    assert pilot.counts() == (2,3)
    assert pilot.create([pilot.base],revision=_fresh_revision(pilot)).status_code==409


def test_concurrent_successors_after_deletion_are_unique(pilot):
    first=pilot.create([pilot.base]); assert first.status_code==201, first.text
    assert pilot.api.delete('/api/tasks/'+first.json()[0]['id'],headers=pilot.headers).status_code==204
    revision=_fresh_revision(pilot)
    barrier=Barrier(2)
    pilot.before_response=lambda:barrier.wait(timeout=10)
    with ThreadPoolExecutor(max_workers=2) as ex:
        results=list(ex.map(lambda _: pilot.create([pilot.base],revision=revision).status_code,range(2)))
    assert sorted(results)==[201,409],results
    assert pilot.counts()==(1,2)


def test_stale_form_and_replayed_generation_are_rejected(pilot):
    before = _fresh_revision(pilot)
    first = pilot.create([pilot.base], revision=before); assert first.status_code == 201, first.text
    first_id = first.json()[0]['id']
    active = _fresh_revision(pilot)
    assert before != active
    _submit_pilot_task(pilot, first_id)
    after = _fresh_revision(pilot)
    assert after != active
    assert pilot.create([pilot.base], revision=active).status_code == 409
    assert pilot.create([pilot.base], revision=before).status_code == 409
    new = pilot.create([pilot.base], revision=after); assert new.status_code == 201, new.text
    _submit_pilot_task(pilot, new.json()[0]['id'])
    assert pilot.create([pilot.base], revision=after).status_code == 409
    assert pilot.counts() == (2,2)
