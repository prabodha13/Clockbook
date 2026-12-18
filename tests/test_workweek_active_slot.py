from copy import deepcopy
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

import main, models, schemas
from test_unsubmitted_task_client_correction import setup_correction, make_task


def move_payload(staff, task, day, minute=600, **extra):
    return schemas.WorkweekActiveSlotMove(task_id=task.id, expected_owner_id=staff.id,
                                          execution_date=day, planned_start_minute=minute, **extra)


def snapshot(task):
    return {c.name: deepcopy(getattr(task,c.name))
            for c in models.TaskInstance.__table__.columns if c.name != "planned_start_minute"}


def starts(db, task):
    return [(e.id,e.member_id,e.task_id,e.started_at) for e in
            db.query(models.ClockStartEvent).filter_by(task_id=task.id).all()]


def test_active_slot_preserves_all_other_fields_and_actual_start_events(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    staff.timezone_name="UTC"
    db.commit()
    today=datetime.now(timezone.utc).date()
    task=make_task(db,staff,client,status="todo",segments=[],execution_date=today,
                   planned_start_minute=480,estimated_minutes=90,planned_reminder_enabled=True)
    other=make_task(db,staff,client,status="todo",segments=[],execution_date=today)
    main.start_task(task.id,schemas.TaskStart(),staff,db)
    assert task.status=="running" and len(starts(db,task))==1
    before,events=snapshot(task),starts(db,task)
    result=main.move_active_workweek_slot(move_payload(staff,task,today),staff,db)
    assert result.planned_start_minute==600
    assert snapshot(result)==before
    assert starts(db,task)==events
    audit=db.query(models.AuditEvent).filter_by(entity_id=task.id,action="workweek_move").one()
    assert audit.changes["planning_only"] is True
    assert audit.changes["old_date"]==audit.changes["new_date"]==today.isoformat()
    main.move_active_workweek_slot(move_payload(staff,task,today),staff,db)
    assert db.query(models.AuditEvent).filter_by(entity_id=task.id,action="workweek_move").count()==1
    # The established shared start path still pauses the previous timer.
    main.start_task(other.id,schemas.TaskStart(),staff,db)
    assert other.status=="running" and task.status=="paused"
    assert task.segments[0]["end"] is not None
    before=snapshot(task)
    main.move_active_workweek_slot(move_payload(staff,task,today,660),staff,db)
    assert snapshot(task)==before
    assert starts(db,task)==events
    assert other.status=="running"


def test_active_slot_rejects_date_scope_status_and_metadata_changes(setup_correction):
    db,staff,admin,sa,client,*_,foreign=setup_correction
    staff.timezone_name="UTC"
    db.commit()
    today=datetime.now(timezone.utc).date()
    task=make_task(db,staff,client,execution_date=today,planned_start_minute=480,estimated_minutes=90)
    before=snapshot(task)
    for day,minute in ((today+timedelta(days=1),600),(today+timedelta(days=7),600),
                       (today-timedelta(days=1),600),(today,1400)):
        with pytest.raises(HTTPException):
            main.move_active_workweek_slot(move_payload(staff,task,day,minute),staff,db)
        db.rollback()
        assert snapshot(task)==before and task.planned_start_minute==480
    for extra in ({"estimated_minutes":60},{"segments":[]},{"planned_reminder_enabled":False},{"status":"todo"}):
        with pytest.raises(ValidationError):
            move_payload(staff,task,today,**extra)
    for day,minute in ((None,600),(today,None),(today,True),(today,1440)):
        with pytest.raises(ValidationError):
            move_payload(staff,task,day,minute)
    with pytest.raises(HTTPException):
        main.move_active_workweek_slot(move_payload(admin,task,today),staff,db)
    db.rollback()
    for status,day,extra in (("todo",today,{}),("submitted",today,{"submitted_at":datetime.utcnow()}),
                             ("paused",None,{}),("paused",today-timedelta(days=1),{})):
        row=make_task(db,staff,client,status=status,execution_date=day,planned_start_minute=480,**extra)
        with pytest.raises(HTTPException):
            main.move_active_workweek_slot(move_payload(staff,row,day or today),staff,db)
        db.rollback()
        assert row.planned_start_minute==480
    # Existing batch/Board/AI movement cannot move started tasks.
    with pytest.raises(HTTPException):
        main.move_workweek(schemas.WorkweekMove(task_ids=[task.id],expected_owner_id=staff.id,
                                               execution_date=today,planned_start_minute=660),staff,db)
    db.rollback()
    assert snapshot(task)==before and task.planned_start_minute==480


def test_active_slot_http_auth_and_strict_payload(setup_correction):
    from fastapi.testclient import TestClient
    db,staff,admin,sa,client,*_,foreign=setup_correction
    staff.timezone_name="UTC"
    today=datetime.now(timezone.utc).date()
    task=make_task(db,staff,client,execution_date=today,planned_start_minute=480,estimated_minutes=90)
    db.add(models.Session(token="active-slot-staff-token",user_id=staff.user_id,member_id=staff.id))
    db.commit()
    http=TestClient(main.app)
    url="/api/workweek/active-slot"
    auth={"Authorization":"Bearer active-slot-staff-token"}
    payload=move_payload(staff,task,today).model_dump(mode="json")
    assert http.patch(url,json=payload).status_code==401
    assert http.patch(url,json={**payload,"estimated_minutes":20},headers=auth).status_code==422
    assert http.patch(url,json={**payload,"expected_owner_id":admin.id},headers=auth).status_code==403
    assert http.patch(url,json={**payload,"task_id":foreign[1]},headers=auth).status_code==404
    before=snapshot(task)
    response=http.patch(url,json=payload,headers=auth)
    assert response.status_code==200,response.text
    assert response.json()["planned_start_minute"]==600
    assert response.json()["status"]=="paused"
    assert response.json()["segments"]==[schemas.Segment.model_validate(seg).model_dump(mode="json") for seg in task.segments]
    db.refresh(task)
    assert task.planned_start_minute==600
    assert snapshot(task)==before
