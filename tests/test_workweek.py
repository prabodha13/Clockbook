from datetime import date
from copy import deepcopy
import pytest
from fastapi import HTTPException
import main, models, schemas
from test_unsubmitted_task_client_correction import setup_correction, make_task


def payload(owner, tasks, day=date(2027,1,4)):
    return schemas.WorkweekMove(expected_owner_id=owner.id, task_ids=[t.id if hasattr(t,'id') else t for t in tasks], execution_date=day)


def test_move_and_return_to_available_preserve_records(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    task=make_task(db,staff,client,status='todo',segments=[])
    before={c.name:deepcopy(getattr(task,c.name)) for c in models.TaskInstance.__table__.columns if c.name not in ('execution_date','plan_for_later','last_missed_plan_date')}
    main.move_workweek(payload(staff,[task]),staff,db)
    assert task.execution_date==date(2027,1,4)
    assert before=={k:getattr(task,k) for k in before}
    assert schemas.TaskOut.model_validate(task).model_dump(mode='json')['execution_date']=='2027-01-04'
    assert any(t.id==task.id for t in main.list_tasks(staff,db))
    main.move_workweek(payload(staff,[task],None),staff,db)
    assert task.execution_date is None and task.plan_for_later is True
    assert before=={k:getattr(task,k) for k in before}
    assert db.query(models.AuditEvent).filter_by(entity_id=task.id,action='workweek_move').count()==2
    main.move_workweek(payload(staff,[task],None),staff,db)
    assert db.query(models.AuditEvent).filter_by(entity_id=task.id,action='workweek_move').count()==2
    main.move_workweek(payload(staff,[task]),staff,db)
    assert task.execution_date==date(2027,1,4) and task.plan_for_later is False



def test_atomic_rejection_and_scope(setup_correction):
    db,staff,admin,sa,client,*rest=setup_correction
    task=make_task(db,staff,client,status='todo',segments=[])
    running=make_task(db,staff,client,status='running',segments=[{'start':'2026-12-07T09:00:00','end':None}])
    for actor,p in [(staff,payload(staff,[task,running])),(staff,payload(admin,[task])),(admin,payload(sa,[task])),(staff,payload(staff,[task,rest[-1][1]]))]:
        with pytest.raises(HTTPException):main.move_workweek(p,actor,db)
        db.rollback(); assert task.execution_date is None and running.execution_date is None
    assert running.status=='running'


def test_bulk_and_assignment_conflict(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    a,b=[make_task(db,staff,client,status='todo',segments=[]) for _ in range(2)]
    result=main.move_workweek(payload(staff,[a,b]),admin,db)
    assert all(t.execution_date==date(2027,1,4) for t in result)
    a.owner_id=admin.id;db.commit()
    with pytest.raises(HTTPException): main.move_workweek(payload(staff,[a],date(2027,1,5)),admin,db)
    db.rollback(); assert a.execution_date==date(2027,1,4)


def test_reassignment_releases_old_daily_plan(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    task=make_task(db,staff,client,status='todo',segments=[],execution_date=date(2027,1,4))
    before=task.id
    moved=main.reassign_task(task.id,schemas.TaskReassign(owner_id=admin.id),admin,db)
    assert moved.id==before and moved.owner_id==admin.id and moved.execution_date is None and moved.segments==[]


def test_past_date_rejected_and_missed_history_retained(setup_correction):
    from datetime import datetime, timedelta, timezone
    db,staff,admin,sa,client,*_=setup_correction
    staff.timezone_name='UTC'
    today=datetime.now(timezone.utc).date()
    yesterday=today-timedelta(days=1)
    task=make_task(db,staff,client,status='todo',segments=[],execution_date=yesterday)
    db.commit()
    for actor in (staff,admin):
        with pytest.raises(HTTPException) as error:
            main.move_workweek(payload(staff,[task],yesterday-timedelta(days=1)),actor,db)
        assert error.value.status_code==400
        db.rollback()
        assert task.execution_date==yesterday
    main.move_workweek(payload(staff,[task],today),admin,db)
    assert task.execution_date==today
    event=db.query(models.AuditEvent).filter_by(entity_id=task.id,action='workweek_move').one()
    assert event.changes['old_date']==yesterday.isoformat()
    assert event.changes['new_date']==today.isoformat()
    assert task.last_missed_plan_date==yesterday


def test_return_missed_work_preserves_flag_and_audit(setup_correction):
    from datetime import datetime, timedelta, timezone
    db,staff,admin,sa,client,*_=setup_correction
    staff.timezone_name='UTC'
    today=datetime.now(timezone.utc).date()
    yesterday=today-timedelta(days=1)
    task=make_task(db,staff,client,status='todo',segments=[],execution_date=yesterday)
    main.move_workweek(payload(staff,[task],None),staff,db)
    assert task.execution_date is None and task.plan_for_later
    assert task.last_missed_plan_date==yesterday
    assert schemas.TaskOut.model_validate(task).model_dump(mode='json')['last_missed_plan_date']==yesterday.isoformat()
    event=db.query(models.AuditEvent).filter_by(entity_id=task.id,action='workweek_move').one()
    assert event.changes['old_date']==yesterday.isoformat() and event.changes['new_date'] is None
    main.move_workweek(payload(staff,[task],today+timedelta(days=7)),staff,db)
    assert task.last_missed_plan_date==yesterday and not task.plan_for_later
    main.move_workweek(payload(staff,[task],None),staff,db)
    assert task.last_missed_plan_date==yesterday and task.plan_for_later


def test_return_to_available_is_atomic_and_scoped(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    task=make_task(db,staff,client,status='todo',segments=[],execution_date=date(2027,1,4))
    running=make_task(db,staff,client,status='running',segments=[{'start':'2026-12-07T09:00:00','end':None}])
    with pytest.raises(HTTPException): main.move_workweek(payload(staff,[task,running],None),staff,db)
    db.rollback(); assert task.execution_date==date(2027,1,4) and not task.plan_for_later
    with pytest.raises(HTTPException): main.move_workweek(payload(admin,[task],None),staff,db)
    db.rollback(); assert task.execution_date==date(2027,1,4)
