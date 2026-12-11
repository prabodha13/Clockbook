from datetime import date
from copy import deepcopy
import pytest
from fastapi import HTTPException
import main, models, schemas
from test_unsubmitted_task_client_correction import setup_correction, make_task


def payload(owner, tasks, day=date(2027,1,4)):
    return schemas.WorkweekMove(expected_owner_id=owner.id, task_ids=[t.id if hasattr(t,'id') else t for t in tasks], execution_date=day)


def test_move_and_clear_preserve_records(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    task=make_task(db,staff,client,status='todo',segments=[])
    before={c.name:deepcopy(getattr(task,c.name)) for c in models.TaskInstance.__table__.columns if c.name!='execution_date'}
    main.move_workweek(payload(staff,[task]),staff,db)
    assert task.execution_date==date(2027,1,4)
    assert before=={k:getattr(task,k) for k in before}
    assert schemas.TaskOut.model_validate(task).model_dump(mode='json')['execution_date']=='2027-01-04'
    assert any(t.id==task.id for t in main.list_tasks(staff,db))
    main.move_workweek(payload(staff,[task],None),admin,db)
    assert task.execution_date is None
    assert db.query(models.AuditEvent).filter_by(entity_id=task.id,action='workweek_move').count()==2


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
    with pytest.raises(HTTPException): main.move_workweek(payload(staff,[a],None),admin,db)
    db.rollback(); assert a.execution_date==date(2027,1,4)


def test_reassignment_releases_old_daily_plan(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    task=make_task(db,staff,client,status='todo',segments=[],execution_date=date(2027,1,4))
    before=task.id
    moved=main.reassign_task(task.id,schemas.TaskReassign(owner_id=admin.id),admin,db)
    assert moved.id==before and moved.owner_id==admin.id and moved.execution_date is None and moved.segments==[]
