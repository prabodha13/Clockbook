from datetime import datetime, timedelta, timezone
from copy import deepcopy
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
import main, models, schemas
from test_unsubmitted_task_client_correction import setup_correction, make_task


def future(days=3):
    return datetime.now(timezone.utc).date()+timedelta(days=days)


def move_data(staff, tasks, day, **kwargs):
    return schemas.WorkweekMove(expected_owner_id=staff.id, task_ids=[t.id for t in tasks], execution_date=day, **kwargs)


def test_calendar_move_estimate_never_changes_timer(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    t=make_task(db,staff,client,status='todo',segments=[])
    before={c.name:deepcopy(getattr(t,c.name)) for c in models.TaskInstance.__table__.columns if c.name not in ('execution_date','plan_for_later','last_missed_plan_date','planned_start_minute','estimated_minutes','planned_reminder_enabled')}
    main.move_workweek(move_data(staff,[t],future(),planned_start_minute=600,estimated_minutes=90),staff,db)
    assert (t.execution_date,t.planned_start_minute,t.estimated_minutes)==(future(),600,90)
    main.move_workweek(move_data(staff,[t],future(),planned_start_minute=660),staff,db)
    assert (t.planned_start_minute,t.estimated_minutes)==(660,90)
    assert before=={k:getattr(t,k) for k in before}
    result=schemas.TaskOut.model_validate(t).model_dump(mode='json')
    assert result['planned_start_minute']==660 and result['estimated_minutes']==90
    assert db.query(models.AuditEvent).filter_by(entity_id=t.id,action='workweek_move').count()==2
    # Legacy date-only moves clear a stale start time but retain the estimate.
    main.move_workweek(move_data(staff,[t],future(4)),staff,db)
    assert t.planned_start_minute is None and t.estimated_minutes==90
    main.move_workweek(move_data(staff,[t],future(4),planned_start_minute=0),staff,db)
    assert t.planned_start_minute==0
    main.move_workweek(move_data(staff,[t],None),staff,db)
    assert t.execution_date is None and t.planned_start_minute is None and t.estimated_minutes==90
    assert before=={k:getattr(t,k) for k in before}


def test_calendar_direct_creation_date_only_and_timed(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    t=main.create_task(schemas.TaskCreate(client_id=client.id,name='Calendar task',execution_date=future(),
        planned_start_minute=510,estimated_minutes=45,plan_for_later=False),staff,db)
    assert t.owner_id==staff.id and t.execution_date==future()
    assert (t.planned_start_minute,t.estimated_minutes,t.status,t.segments)==(510,45,'todo',[])
    d=main.create_task(schemas.TaskCreate(client_id=client.id,name='Date only',execution_date=future(4)),staff,db)
    assert d.execution_date==future(4) and not d.plan_for_later and d.planned_start_minute is None and d.estimated_minutes is None
    legacy=main.create_task(schemas.TaskCreate(client_id=client.id,name='Existing behaviour',plan_for_later=True),staff,db)
    assert legacy.execution_date is None and legacy.plan_for_later and legacy.planned_start_minute is None


def test_calendar_rejects_invalid_and_cross_scope_atomically(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    t=make_task(db,staff,client,status='todo',segments=[])
    b=make_task(db,staff,client,status='todo',segments=[])
    running=make_task(db,staff,client,status='running',segments=[{'start':'2026-12-07T09:00:00','end':None}])
    requests=[
      (staff,move_data(staff,[t],future(-1),planned_start_minute=600)),
      (staff,move_data(staff,[t],future(),planned_start_minute=1400,estimated_minutes=60)),
      (staff,move_data(staff,[t],None,planned_start_minute=600)),
      (staff,move_data(staff,[t,b],future(),planned_start_minute=600)),
      (staff,move_data(staff,[t,running],future(),planned_start_minute=600)),
      (staff,move_data(admin,[t],future(),planned_start_minute=600)),
      (admin,move_data(sa,[t],future(),planned_start_minute=600)),
    ]
    for actor,payload in requests:
        with pytest.raises(HTTPException): main.move_workweek(payload,actor,db)
        db.rollback()
        assert t.execution_date is None and t.planned_start_minute is None and t.estimated_minutes is None
    before=db.query(models.TaskInstance).count()
    for kw in ({'execution_date':future(-1)},{'execution_date':future(),'planned_start_minute':1430,'estimated_minutes':60},{'planned_start_minute':600},{'execution_date':future(),'plan_for_later':True},{'execution_date':future(),'owner_id':admin.id}):
        with pytest.raises(HTTPException):main.create_task(schemas.TaskCreate(name='Invalid',client_id=client.id,**kw),staff,db)
        db.rollback()
        assert db.query(models.TaskInstance).count()==before
    for kwargs in ({'planned_start_minute':True},{'planned_start_minute':1440},{'estimated_minutes':0},{'estimated_minutes':1.5}):
        with pytest.raises(ValidationError):move_data(staff,[t],future(),**kwargs)


def test_slot_reassignment_and_no_estimate(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    t=make_task(db,staff,client,status='todo',segments=[],execution_date=future(),planned_start_minute=600,estimated_minutes=60)
    main.move_workweek(move_data(staff,[t],future(),estimated_minutes=None),staff,db)
    assert t.planned_start_minute==600 and t.estimated_minutes is None
    main.move_workweek(move_data(staff,[t],future(),planned_start_minute=None),staff,db)
    assert t.execution_date==future() and t.planned_start_minute is None
    main.move_workweek(move_data(staff,[t],future(),planned_start_minute=600,estimated_minutes=30),staff,db)
    moved=main.reassign_task(t.id,schemas.TaskReassign(owner_id=admin.id),admin,db)
    assert moved.execution_date is None and moved.planned_start_minute is None
    assert moved.estimated_minutes==30


def test_reminder_self_leave_guard(setup_correction,monkeypatch):
    db,staff,admin,sa,client,*_=setup_correction
    monkeypatch.setattr(main,'_enforce_rate_limit',lambda *args:None)
    monkeypatch.setattr(main,'_calamari_credentials',lambda db:None)
    assert main.planner_reminder_availability(staff,db)=={'allowed':True,'leave_connected':False}
    monkeypatch.setattr(main,'_calamari_credentials',lambda db:('test','secret'))
    today=datetime.now(timezone.utc).astimezone(main._member_zone(staff)).date().isoformat()
    def row(email):
        return {'status':'APPROVED','absenceCategory':'TIMEOFF','employeeEmail':email,'from':today,'to':today,'reason':'PRIVATE'}
    monkeypatch.setattr(main,'_calamari_post',lambda *args:[row(admin.email)])
    assert main.planner_reminder_availability(staff,db)=={'allowed':True,'leave_connected':True}
    monkeypatch.setattr(main,'_calamari_post',lambda *args:[row(staff.email)])
    assert main.planner_reminder_availability(staff,db)=={'allowed':False,'leave_connected':True}
    def fail(*args):raise HTTPException(502,'PRIVATE')
    monkeypatch.setattr(main,'_calamari_post',fail)
    assert main.planner_reminder_availability(staff,db)=={'allowed':False,'leave_connected':True}


def test_per_task_reminder_opt_in_scope_and_move(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    day=future()
    t=main.create_task(schemas.TaskCreate(client_id=client.id,name='Timed reminder',
        execution_date=day,planned_start_minute=480,estimated_minutes=30,planned_reminder_enabled=True),staff,db)
    assert t.planned_reminder_enabled and t.status=='todo' and t.segments==[]
    assert schemas.TaskOut.model_validate(t).planned_reminder_enabled is True
    other=main.create_task(schemas.TaskCreate(client_id=client.id,name='No reminder',
        execution_date=day,planned_start_minute=480),staff,db)
    assert other.planned_reminder_enabled is False
    # Existing opt-in follows a timed drag (same task/owner). Untiming clears it.
    main.move_workweek(move_data(staff,[t],future(4),planned_start_minute=540),staff,db)
    assert t.planned_reminder_enabled and t.planned_start_minute==540
    main.move_workweek(move_data(staff,[t],future(4),planned_reminder_enabled=False),staff,db)
    assert not t.planned_reminder_enabled and t.planned_start_minute==540
    main.move_workweek(move_data(staff,[t],future(4),planned_reminder_enabled=True),staff,db)
    assert t.planned_reminder_enabled
    with pytest.raises(HTTPException) as e:
        main.move_workweek(move_data(staff,[t],future(4),planned_reminder_enabled=False),admin,db)
    assert e.value.status_code==403
    db.rollback()
    assert t.planned_reminder_enabled
    main.move_workweek(move_data(staff,[t],future(5)),staff,db)
    assert not t.planned_reminder_enabled and t.planned_start_minute is None
    with pytest.raises(HTTPException):
        main.move_workweek(move_data(staff,[t],future(5),planned_reminder_enabled=True),staff,db)
    db.rollback()
    assert not t.planned_reminder_enabled
    with pytest.raises(HTTPException):
        main.create_task(schemas.TaskCreate(client_id=client.id,name='Invalid reminder',execution_date=day,planned_reminder_enabled=True),staff,db)
    db.rollback()
    with pytest.raises(HTTPException):
        main.create_task(schemas.TaskCreate(client_id=client.id,name='Other employee reminder',owner_id=staff.id,execution_date=day,planned_start_minute=480,planned_reminder_enabled=True),admin,db)
    db.rollback()
    with pytest.raises(ValidationError):
        move_data(staff,[t],day,planned_reminder_enabled='yes')
    main.move_workweek(move_data(staff,[t],future(5),planned_start_minute=480,planned_reminder_enabled=True),staff,db)
    moved=main.reassign_task(t.id,schemas.TaskReassign(owner_id=admin.id),admin,db)
    assert moved.execution_date is None and moved.planned_start_minute is None and not moved.planned_reminder_enabled
