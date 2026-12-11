from datetime import timedelta
import importlib.util
from pathlib import Path
import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, text
from alembic.migration import MigrationContext
from alembic.operations import Operations
import main, models, planner
from test_planner import endpoint, plan
from test_planner_presets_bulk import payload_for
from test_unsubmitted_task_client_correction import setup_correction


def test_delete_schedule_permissions_and_version(setup_correction):
    db,staff,admin,sa,client,new,other,*_=setup_correction
    create=endpoint('/api/planner','POST'); delete=endpoint('/api/planner/{sid}','DELETE')
    p=plan(client,staff,start_date=planner.local_today(staff)+timedelta(days=5))
    s=create(p,admin,db)
    for actor,version,code in [(staff,s['version'],403),(admin,s['version']+1,409)]:
        with pytest.raises(HTTPException) as e: delete(s['id'],version,True,actor,db)
        assert e.value.status_code==code
    outside=create(plan(other,sa,start_date=p.start_date),sa,db)
    with pytest.raises(HTTPException) as e: delete(outside['id'],outside['version'],True,admin,db)
    assert e.value.status_code==404
    assert delete(s['id'],s['version'],False,admin,db)['deleted']
    assert db.get(models.PlannerSchedule,s['id']) is None
    assert db.get(models.PlannerSchedule,outside['id']) is not None


def released(db,staff,admin,client):
    r=endpoint('/api/planner','POST')(plan(client,staff,slots=[dict(name='A',owner_id=staff.id),dict(name='B',owner_id=staff.id)]),admin,db)
    schedule=db.get(models.PlannerSchedule,r['id']); planner.release(db,schedule,admin,main)
    work=db.query(models.PlannerWorkItem).filter_by(schedule_id=schedule.id).one()
    return schedule,work,[db.get(models.TaskInstance,x['task_id']) for x in work.task_links]


def test_unused_deletion_is_explicit_and_atomic(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    s,w,tasks=released(db,staff,admin,client)
    ids=[t.id for t in tasks]; wid=w.id; sid=s.id; version=s.version
    other=models.TaskInstance(client_id=client.id,client_name=client.name,name='Independent',owner_id=staff.id,status='todo',segments=[]);db.add(other);db.commit();otherid=other.id
    delete=endpoint('/api/planner/{sid}','DELETE')
    with pytest.raises(HTTPException) as e: delete(sid,version,False,admin,db)
    assert e.value.status_code==409
    assert delete(sid,version,True,admin,db)['removed_tasks']==2
    assert all(db.get(models.TaskInstance,i) is None for i in ids)
    assert db.get(models.PlannerWorkItem,wid) is None and db.get(models.PlannerSchedule,sid) is None
    assert db.get(models.TaskInstance,otherid) is not None
    planner.run_due(main)
    assert db.get(models.PlannerSchedule,sid) is None


@pytest.mark.parametrize('change',[{'status':'running'},{'segments':[{'start':'2026-12-10T09:00:00','end':'2026-12-10T09:10:00'}]},{'adjusted_seconds':0},{'status':'submitted'},{'pushed_to_karbon':True}])
def test_history_blocks_entire_deletion(setup_correction,change):
    db,staff,admin,sa,client,*_=setup_correction
    s,w,tasks=released(db,staff,admin,client)
    for k,v in change.items():setattr(tasks[1],k,v)
    if change.get('status')=='submitted':tasks[1].submitted_pod_id=staff.pod_id
    db.commit(); sid=s.id; wid=w.id; ids=[t.id for t in tasks]
    with pytest.raises(HTTPException) as e: endpoint('/api/planner/{sid}','DELETE')(sid,s.version,True,admin,db)
    assert e.value.status_code==409
    assert db.get(models.PlannerSchedule,sid) and db.get(models.PlannerWorkItem,wid)
    assert all(db.get(models.TaskInstance,i) is not None for i in ids)


def test_preset_use_and_delete(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    create=endpoint('/api/planner/presets','POST'); delete=endpoint('/api/planner/presets/{pid}','DELETE')
    p=plan(client,staff,start_date=planner.local_today(staff)+timedelta(days=5))
    preset=create(payload_for(p),sa,db)
    assert not preset['used']
    for actor in (staff,admin):
        with pytest.raises(HTTPException) as e: delete(preset['id'],preset['version'],actor,db)
        assert e.value.status_code==403
    assert delete(preset['id'],preset['version'],sa,db)['deleted']
    used=create(payload_for(p),sa,db)
    p.schedule_template_id=used['id']; schedule=endpoint('/api/planner','POST')(p,admin,db)
    record=db.get(models.PlannerScheduleTemplate,used['id']); assert record.used
    with pytest.raises(HTTPException) as e: delete(record.id,record.version,sa,db)
    assert e.value.status_code==409
    assert db.get(models.PlannerSchedule,schedule['id']) is not None
    assert endpoint('/api/planner/presets/{pid}','PATCH')(record.id,record.version,True,sa,db)['archived']


def test_legacy_usage_migration():
    engine=create_engine('sqlite://')
    with engine.begin() as conn:
        conn.execute(text('CREATE TABLE planner_schedule_templates (id VARCHAR PRIMARY KEY)'))
        conn.execute(text("INSERT INTO planner_schedule_templates VALUES ('legacy')"))
        path=Path(__file__).resolve().parents[1]/'alembic/versions/0016_planner_preset_usage.py'
        spec=importlib.util.spec_from_file_location('usage_migration',path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);m.op=Operations(MigrationContext.configure(conn));m.upgrade();m.upgrade()
        assert conn.execute(text('SELECT used FROM planner_schedule_templates')).scalar()==1


def test_startup_migration_protects_legacy_and_is_idempotent():
    engine=create_engine('sqlite://')
    with engine.begin() as conn:
        conn.execute(text('CREATE TABLE planner_schedule_templates (id VARCHAR PRIMARY KEY)'))
        conn.execute(text("INSERT INTO planner_schedule_templates VALUES ('legacy')"))
        planner.ensure_preset_usage_column(conn);planner.ensure_preset_usage_column(conn)
        assert conn.execute(text('SELECT used FROM planner_schedule_templates')).scalar()==1
        conn.execute(text("INSERT INTO planner_schedule_templates (id) VALUES ('old_app')"))
        assert conn.execute(text("SELECT used FROM planner_schedule_templates WHERE id='old_app'")).scalar()==1


def test_bulk_preset_use_is_atomic(setup_correction):
    db,staff,admin,sa,client,new,other,*_=setup_correction
    p=plan(client,staff,start_date=planner.local_today(staff)+timedelta(days=5))
    preset=endpoint('/api/planner/presets','POST')(payload_for(p),sa,db)
    p.schedule_template_id=preset['id']
    bulk=endpoint('/api/planner/bulk','POST')
    bad=plan(other,staff,start_date=p.start_date,schedule_template_id=preset['id'])
    with pytest.raises(HTTPException):bulk(planner.BulkPlans(plans=[p,bad]),admin,db)
    assert db.query(models.PlannerSchedule).count()==0
    assert not db.get(models.PlannerScheduleTemplate,preset['id']).used
    good=plan(new,staff,start_date=p.start_date,schedule_template_id=preset['id'])
    assert len(bulk(planner.BulkPlans(plans=[p,good]),admin,db)['schedules'])==2
    assert db.get(models.PlannerScheduleTemplate,preset['id']).used


def test_generated_task_delete_admin_only(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    schedule,work,tasks=released(db,staff,admin,client)
    first,second=tasks
    for actor in (staff,):
        with pytest.raises(HTTPException) as error:
            main.delete_task(first.id,actor,db)
        assert error.value.status_code==403
        db.rollback()
    assert db.get(models.TaskInstance,first.id) is not None
    first_id=first.id
    main.delete_task(first_id,admin,db)
    assert db.get(models.TaskInstance,first_id) is None
    assert db.get(models.PlannerWorkItem,work.id) is not None
    second.status='running'; db.commit()
    with pytest.raises(HTTPException) as error:
        main.delete_task(second.id,admin,db)
    assert error.value.status_code==409
    db.rollback()
    second.status='todo'; second.segments=[{'start':'2026-12-10T09:00:00','end':'2026-12-10T09:10:00'}]; db.commit()
    with pytest.raises(HTTPException) as error:
        main.delete_task(second.id,sa,db)
    assert error.value.status_code==409
    assert db.get(models.TaskInstance,second.id) is not None
