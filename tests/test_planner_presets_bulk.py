from datetime import timedelta, date
from pathlib import Path
import importlib.util
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect, text
from alembic.migration import MigrationContext
from alembic.operations import Operations
import main, models, planner
from test_planner import endpoint, plan
from test_unsubmitted_task_client_correction import setup_correction


def payload_for(p, name='Monthly bookkeeping', include_tasks=True):
    spec=p.model_dump(include=set(planner.SchedulePattern.model_fields),mode='json')
    spec['slots']=[s.model_dump(include=set(planner.PresetSlot.model_fields)) for s in p.slots] if include_tasks else []
    if not include_tasks: spec['template_id']=None
    return planner.PresetInput(name=name,spec=spec)


def test_presets_generic_scope_and_snapshot(setup_correction):
    db,staff,admin,sa,client,new,other,shared,internal,foreign=setup_correction
    create=endpoint('/api/planner/presets','POST')
    listing=endpoint('/api/planner/presets','GET')
    edit=endpoint('/api/planner/presets/{pid}','PUT')
    archive=endpoint('/api/planner/presets/{pid}','PATCH')
    p=plan(client,staff,start_date=planner.local_today(sa)+timedelta(days=10))
    payload=payload_for(p,include_tasks=False)
    payload.spec.example_release_date=date(2026,12,1)
    for actor in (staff,admin):
        with pytest.raises(HTTPException) as err: create(payload,actor,db)
        assert err.value.status_code==403
    saved=create(payload,sa,db)
    assert saved['spec']['slots']==[]
    assert saved['spec']['example_release_date']=='2026-12-01'
    assert not {'client_id','owner_id','start_date','end_date','past_policy','anchor_day'}.intersection(saved['spec'])
    assert listing(staff,db)[0]['id']==saved['id']
    # A normal schedule created from the reusable settings is independent.
    scheduled=endpoint('/api/planner','POST')(p,admin,db)
    modified=payload_for(p); modified.spec.due_days=20; modified.spec.example_release_date=date(2026,12,15)
    changed=edit(saved['id'],modified,saved['version'],sa,db)
    assert changed['spec']['due_days']==20
    assert changed['spec']['example_release_date']=='2026-12-15'
    assert db.get(models.PlannerSchedule,scheduled['id']).spec['due_days']==5
    assert not {'owner_id','bank_account_id','hours'}.intersection(changed['spec']['slots'][0])
    with pytest.raises(HTTPException) as err: create(payload_for(p,'MONTHLY BOOKKEEPING'),sa,db)
    assert err.value.status_code==409
    archived=archive(changed['id'],changed['version'],True,sa,db)
    assert not listing(staff,db)
    assert listing(sa,db)[0]['archived']
    restored=archive(archived['id'],archived['version'],False,sa,db)
    assert listing(staff,db)[0]['id']==restored['id']
    with pytest.raises(HTTPException) as err: edit(saved['id'],modified,saved['version'],sa,db)
    assert err.value.status_code==409


def test_preset_cannot_store_client_or_assignee_and_checks_task_template(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    p=plan(client,staff)
    payload=payload_for(p).model_dump()
    for field,value in [('client_id',client.id),('start_date','2027-01-01')]:
        bad={**payload,'spec':{**payload['spec'],field:value}}
        with pytest.raises(ValidationError): planner.PresetInput.model_validate(bad)
    for field,value in [('owner_id',staff.id),('bank_account_id','bank'),('hours',1)]:
        bad={**payload,'spec':{**payload['spec'],'slots':[{**payload['spec']['slots'][0],field:value}]}}
        with pytest.raises(ValidationError): planner.PresetInput.model_validate(bad)
    t=models.Template(name='Bookkeeping',field='Bookkeeping'); db.add(t); db.flush()
    tt=models.TemplateTask(template_id=t.id,name='Reconcile',requires_bank_account=True);db.add(tt);db.commit()
    p.template_id=t.id;p.slots=[planner.Slot(owner_id=staff.id,template_task_id=tt.id)]
    saved=endpoint('/api/planner/presets','POST')(payload_for(p),sa,db)
    assert saved['spec']['slots'][0]['template_task_id']==tt.id
    # Bank accounts are required only when planning for an actual client.
    assert 'bank_account_id' not in saved['spec']['slots'][0]
    p.slots*=2
    with pytest.raises(HTTPException): endpoint('/api/planner/presets','POST')(payload_for(p,'Duplicate tasks'),sa,db)
    p.slots=[planner.Slot(owner_id=staff.id,template_task_id='missing')]
    with pytest.raises(HTTPException): endpoint('/api/planner/presets','POST')(payload_for(p,'Invalid task'),sa,db)


def test_bulk_atomic_scope_and_retry(setup_correction):
    db,staff,admin,sa,client,new,other,shared,internal,foreign=setup_correction
    bulk=endpoint('/api/planner/bulk','POST')
    start=planner.local_today(admin)+timedelta(days=5)
    a=plan(client,staff,start_date=start); b=plan(new,staff,start_date=start)
    for actor,plans in [(staff,[a,b]),(admin,[a,plan(other,staff,start_date=start)]),(admin,[a,plan(new,sa,start_date=start)]),(admin,[a,a])]:
        with pytest.raises(HTTPException): bulk(planner.BulkPlans(plans=plans),actor,db)
        assert db.query(models.PlannerSchedule).count()==0
    result=bulk(planner.BulkPlans(plans=[a,b]),admin,db)
    assert len(result['schedules'])==2
    assert {s['spec']['client_id'] for s in result['schedules']}=={client.id,new.id}
    assert db.query(models.PlannerSchedule).count()==2
    with pytest.raises(HTTPException) as err: bulk(planner.BulkPlans(plans=[a,b]),admin,db)
    assert err.value.status_code==409
    assert db.query(models.PlannerSchedule).count()==2
    # Existing schedule conflict stops the entire batch even when it is last.
    with pytest.raises(HTTPException): bulk(planner.BulkPlans(plans=[plan(shared,staff,start_date=start),a]),admin,db)
    assert db.query(models.PlannerSchedule).count()==2


def test_bulk_bank_validation_and_release(setup_correction):
    db,staff,admin,sa,client,new,*_=setup_correction
    t=models.Template(name='Bank',field='Bookkeeping');db.add(t);db.flush()
    tt=models.TemplateTask(template_id=t.id,name='Bank reconciliation',requires_bank_account=True,period_types=['monthly'],period_required=True);db.add(tt)
    a=models.BankAccount(client_id=client.id,name='Account A');b=models.BankAccount(client_id=new.id,name='Account B');c=models.BankAccount(client_id=new.id,name='Account C');db.add_all([a,b,c]);db.commit()
    def make(cl,ids): return plan(cl,staff,template_id=t.id,slots=[dict(owner_id=staff.id,template_task_id=tt.id,bank_account_id=i) for i in ids])
    bulk=endpoint('/api/planner/bulk','POST')
    for wrong in ([a.id],[b.id,b.id],[None]):
        with pytest.raises(HTTPException): bulk(planner.BulkPlans(plans=[make(client,[a.id]),make(new,wrong)]),admin,db)
        assert db.query(models.PlannerSchedule).count()==0
    result=bulk(planner.BulkPlans(plans=[make(client,[a.id]),make(new,[b.id,c.id])]),admin,db)
    planner.run_due(main);db.expire_all()
    works=db.query(models.PlannerWorkItem).all();assert len(works)==2
    tasks=db.query(models.TaskInstance).all();assert len(tasks)==3
    assert {x.bank_account_id for x in tasks}=={a.id,b.id,c.id}
    assert all(x.owner_id==staff.id and x.status=='todo' for x in tasks)
    planner.run_due(main);db.expire_all();assert db.query(models.TaskInstance).count()==3


def test_restart_archive_duplicate_and_history(setup_correction):
    db,staff,admin,sa,client,new,*_=setup_correction
    start=planner.local_today(admin)
    p=plan(client,staff,start_date=start,frequency='monthly')
    original=endpoint('/api/planner','POST')(p,admin,db)
    planner.run_due(main);db.expire_all()
    s=db.get(models.PlannerSchedule,original['id']);w=db.query(models.PlannerWorkItem).filter_by(schedule_id=s.id).one();task=db.get(models.TaskInstance,w.task_links[0]['task_id']);task.adjusted_seconds=3600;db.commit()
    work_id,task_id,sid=w.id,task.id,s.id
    change=endpoint('/api/planner/{sid}','PATCH');restart=endpoint('/api/planner/{sid}/restart','POST');duplicate=endpoint('/api/planner/{sid}/duplicate','POST')
    ended=change(sid,s.version,'ended',admin,db)
    with pytest.raises(HTTPException): change(sid,ended['version'],'active',admin,db)
    with pytest.raises(HTTPException): restart(sid,plan(client,staff,start_date=start),ended['version'],admin,db)
    if start.day<28:
        with pytest.raises(HTTPException): restart(sid,plan(client,staff,start_date=start+timedelta(days=1)),ended['version'],admin,db)
    with pytest.raises(HTTPException): restart(sid,plan(new,staff,start_date=planner.add_months(start,1)),ended['version'],admin,db)
    archived=change(sid,ended['version'],'archived',admin,db)
    with pytest.raises(HTTPException): restart(sid,plan(client,staff,start_date=planner.add_months(start,1)),archived['version'],admin,db)
    copy=duplicate(sid,plan(new,staff,start_date=planner.add_months(start,1)),archived['version'],admin,db)
    assert copy['id']!=sid and copy['spec']['client_id']==new.id
    restored=change(sid,archived['version'],'ended',admin,db)
    restarted=restart(sid,plan(client,staff,start_date=planner.add_months(start,1)),restored['version'],admin,db)
    assert restarted['id']==sid and restarted['state']=='active'
    assert db.get(models.PlannerWorkItem,work_id).schedule_id==sid
    assert db.get(models.TaskInstance,task_id).adjusted_seconds==3600
    result=endpoint('/api/planner','GET')(admin,db)
    assert next(x for x in result['schedules'] if x['id']==sid)['last_generated_date']==start
    assert len(result['work_items'])==1


def test_new_migration_idempotent():
    engine=create_engine('sqlite://')
    with engine.begin() as conn:
        conn.execute(text('CREATE TABLE tenants (id VARCHAR PRIMARY KEY)'))
        ctx=MigrationContext.configure(conn)
        path=Path(__file__).resolve().parents[1]/'alembic/versions/0015_planner_presets.py'
        spec=importlib.util.spec_from_file_location('migration',path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);m.op=Operations(ctx)
        m.upgrade();m.upgrade()
        assert 'planner_schedule_templates' in inspect(conn).get_table_names()
        assert inspect(conn).get_unique_constraints('planner_schedule_templates')[0]['column_names']==['tenant_id','name_key']


def test_deleted_unused_planner_work_hidden_without_recreation(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    p=plan(client,staff,slots=[dict(name='Unused',owner_id=staff.id),dict(name='Tracked',owner_id=staff.id)])
    result=endpoint('/api/planner','POST')(p,admin,db)
    planner.run_due(main);db.expire_all()
    work=db.query(models.PlannerWorkItem).filter_by(schedule_id=result['id']).one()
    a,b=[db.get(models.TaskInstance,l['task_id']) for l in work.task_links]
    a_id,b_id=a.id,b.id
    b.adjusted_seconds=120;db.commit()
    with pytest.raises(HTTPException) as err: main.delete_task(b_id,admin,db)
    assert err.value.status_code==409
    main.delete_task(a_id,admin,db)
    visible=endpoint('/api/planner','GET')(staff,db)['work_items']
    assert len(visible)==1 and [t['task_id'] for t in visible[0]['tasks']]==[b_id]
    # A second entirely unused occurrence is removed from display, not from the ledger.
    p2=plan(client,staff,name='Unused recurring work')
    second=endpoint('/api/planner','POST')(p2,admin,db)
    planner.run_due(main);db.expire_all()
    w2=db.query(models.PlannerWorkItem).filter_by(schedule_id=second['id']).one()
    main.delete_task(w2.task_links[0]['task_id'],admin,db)
    assert {w['id'] for w in endpoint('/api/planner','GET')(staff,db)['work_items']}=={work.id}
    assert db.get(models.PlannerWorkItem,w2.id) is not None
    planner.run_due(main);db.expire_all()
    assert db.query(models.PlannerWorkItem).filter_by(schedule_id=second['id']).count()==1
    assert db.get(models.TaskInstance,w2.task_links[0]['task_id']) is None
    compact=endpoint('/api/planner','GET')(staff,db,include_work=False)
    assert compact['work_items']==[] and compact['schedules']==[]
    assert len(endpoint('/api/planner','GET')(admin,db,include_work=False)['schedules'])==2
