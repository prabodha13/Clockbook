from datetime import date, datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import database
import main
import models
import schemas
import task_continuation as continuation
from test_invariants import seed, make_task
from test_karbon_work_lifecycle import enable, patch_mock, close, submit, CLOSE
from test_karbon_planner_combined import kp


def segments(start, seconds=1800):
    return [{"start": start.isoformat()+"Z", "end": (start+timedelta(seconds=seconds)).isoformat()+"Z"}]


def test_destination_uses_employee_local_day_and_skips_weekend():
    member = SimpleNamespace(timezone_name="Asia/Colombo")
    now = datetime(2026, 12, 18, 12)
    task = SimpleNamespace(status="paused", segments=segments(now-timedelta(hours=1)))
    assert continuation.destination(main, member, task, now) == (date(2026, 12, 21), False)
    task.segments = segments(now-timedelta(days=1))
    assert continuation.destination(main, member, task, now) == (date(2026, 12, 18), True)
    member.timezone_name = "America/New_York"
    now = datetime(2026, 12, 19, 2)  # still Friday in New York
    task.segments = segments(now-timedelta(hours=1))
    assert continuation.destination(main, member, task, now) == (date(2026, 12, 21), False)


def test_today_submit_and_continue_keeps_time_and_native_deadline():
    db, member, client = seed("tenant_continue_native", "continuenative")
    try:
        member.timezone_name = "UTC"; db.commit()
        now = datetime.utcnow()
        today = now.date()
        old_segments = segments(now-timedelta(hours=2))
        task = make_task(db, member, client, "Bookkeeping", status="paused", segments=old_segments,
                         execution_date=today, tracks_number_label="Bills", start_count=5,
                         source_template_task_id="historical-template-slot", source_template_name="Historical template",
                         period_types=["monthly"], period_required=True,
                         planned_start_minute=480, estimated_minutes=90, planned_reminder_enabled=True)
        due = today+timedelta(days=7)
        parent = models.PlannerWorkItem(tenant_id=member.tenant_id, schedule_id="existing-schedule",
            source="native", source_key="existing-occurrence", planned_date=today, due_date=due,
            name="Monthly bookkeeping", client_id=client.id, period_start=today, period_end=today,
            task_links=[{"task_id":task.id,"owner_id":member.id,"name":task.name,"hours":1.5}])
        db.add(parent);db.commit()
        payload=schemas.TaskSubmit(note="Actual work done",end_count=15,period_type="monthly",period_year=2026,period_number=12)
        result=main.submit_continue(task.id,payload,member,db)
        old,new=result["submitted"],result["continuation"]
        assert old.status=="submitted" and old.segments==old_segments and old.note=="Actual work done"
        assert old.start_count==5 and old.end_count==15 and old.execution_date==today
        assert new.id!=old.id and new.status=="todo" and new.segments==[] and new.note==""
        assert new.start_count is None and new.end_count is None and new.adjusted_seconds is None
        assert new.submitted_at is None and not new.pushed_to_karbon and new.last_heartbeat_at is None
        assert new.tracks_number_label=="Bills" and new.source_template_task_id==old.source_template_task_id
        assert new.period_required and new.period_type=="monthly" and new.period_number==12
        assert not new.planned_reminder_enabled and new.planned_start_minute is None and new.estimated_minutes is None
        # If the actual clock was before 02:00 UTC, the synthetic time is from yesterday.
        expected, _=continuation.destination(main, member, SimpleNamespace(status="paused",segments=old_segments),now)
        assert new.execution_date==expected and result["start_today"] is False
        db.refresh(parent)
        assert parent.due_date==due and parent.task_links[0]["hours"]==1.5
        assert parent.task_links[1]["task_id"]==new.id and parent.task_links[1]["hours"]==0
        assert db.query(models.PlannerWorkItem).count()==1
        snapshot=db.query(models.TimeIntegrityAuditEntry).filter_by(task_id=old.id).all()
        assert len(snapshot)==1
        assert db.query(models.TimeIntegrityAuditEntry).filter_by(task_id=new.id).count()==0
        retry=main.submit_continue(old.id,payload,member,db)
        assert retry["continuation"].id==new.id and db.query(models.TaskInstance).count()==2
        assert db.query(models.TimeIntegrityAuditEntry).filter_by(task_id=old.id).count()==1
    finally:db.close()


def test_previous_day_continuation_stays_todo_until_explicit_start_and_keeps_history():
    db, member, client = seed("tenant_continue_prior", "continueprior")
    try:
        member.timezone_name="UTC";db.commit()
        old_segments=segments(datetime.utcnow()-timedelta(days=2))
        old=make_task(db,member,client,"Prior work",status="paused",segments=old_segments)
        with pytest.raises(HTTPException) as e:
            main.start_task(old.id,schemas.TaskStart(),member,db)
        assert e.value.status_code==409
        result=main.submit_continue(old.id,schemas.TaskSubmit(),member,db)
        new=result["continuation"]
        assert result["start_today"] is False and new.execution_date==datetime.utcnow().date()
        assert new.status=="todo" and new.segments==[]
        # Simulate a continuation created before the fix; an old audit flag
        # must never cause a retry to instruct an older UI to start the task.
        event = db.query(models.AuditEvent).filter_by(entity_id=old.id, action=continuation.ACTION).one()
        event.changes = {**event.changes, "start_today": True}
        db.commit()
        retry = main.submit_continue(old.id,schemas.TaskSubmit(),member,db)
        assert retry["start_today"] is False and retry["continuation"].id==new.id
        assert retry["continuation"].status=="todo" and retry["continuation"].segments==[]
        main.start_task(new.id,schemas.TaskStart(),member,db)
        db.refresh(old);db.refresh(new)
        assert old.segments==old_segments and old.status=="submitted"
        assert new.status=="running" and len(new.segments)==1
        assert main.submit_continue(old.id,schemas.TaskSubmit(),member,db)["start_today"] is False
    finally:db.close()


def test_invalid_submit_and_atomic_failure_cannot_create_successor(monkeypatch):
    db, member, client = seed("tenant_continue_rollback", "continuerollback")
    try:
        old=make_task(db,member,client,"Needs period",status="paused",segments=segments(datetime.utcnow()-timedelta(hours=1)),
                      period_types=["monthly"],period_required=True)
        with pytest.raises(HTTPException):
            main.submit_continue(old.id,schemas.TaskSubmit(),member,db)
        db.refresh(old);assert old.status=="paused" and db.query(models.TaskInstance).count()==1
        payload=schemas.TaskSubmit(period_type="monthly",period_year=2026,period_number=12)
        orig_add=db.add
        def fail_on_new(obj,*args,**kwargs):
            if isinstance(obj,models.TaskInstance) and obj.id!=old.id:
                raise RuntimeError("synthetic continuation insert failure")
            return orig_add(obj,*args,**kwargs)
        with monkeypatch.context() as m:
            m.setattr(db,"add",fail_on_new)
            with pytest.raises(RuntimeError):
                main.submit_continue(old.id,payload,member,db)
        db.refresh(old);assert old.status=="paused" and db.query(models.TaskInstance).count()==1
        assert db.query(models.TimeIntegrityAuditEntry).filter_by(task_id=old.id).count()==0
        main.submit_task(old.id,payload,member,db)
        with pytest.raises(HTTPException) as e:
            main.submit_continue(old.id,payload,member,db)
        assert e.value.status_code==409 and db.query(models.TaskInstance).count()==1
    finally:db.close()


def test_karbon_continuation_retains_template_bank_period_and_close_gate(kp, monkeypatch):
    enable(kp);calls=patch_mock(kp,monkeypatch)
    r=kp.plan(tasks=[kp.template_task],day=kp.today);assert r.status_code==201,r.text
    task_id=r.json()[0]["id"]
    payload={"note":"Unfinished","period_type":"monthly","period_year":2026,"period_number":11}
    with database.SessionLocal() as db:
        db.info["tenant_id"]=kp.tenant
        t=db.get(models.TaskInstance,task_id);t.status="paused";t.segments=segments(datetime.utcnow()-timedelta(days=1));db.commit()
    assert kp.api.get(CLOSE+task_id,headers=kp.headers).json()["available"]
    r=kp.api.post(f"/api/tasks/{task_id}/submit-continue",headers=kp.headers,json=payload)
    assert r.status_code==200,r.text
    data=r.json();new=data["continuation"];old=data["submitted"];new_id=new["id"]
    assert data["start_today"] is False and new["execution_date"]==kp.today
    assert new["status"]=="todo" and new["segments"]==[]
    assert new["bank_account_id"]==kp.bank and new["source_template_task_id"]==kp.tt
    assert new["period_type"]=="monthly" and new["period_number"]==11
    assert old["status"]=="submitted" and kp.counts()==(2,2,1) and not calls
    assert kp.row["PrimaryStatus"]=="Ready To Start"
    retry=kp.api.post(f"/api/tasks/{task_id}/submit-continue",headers=kp.headers,json=payload)
    assert retry.status_code==200 and retry.json()["continuation"]["id"]==new_id and kp.counts()==(2,2,1)
    foreign=kp.api.post(f"/api/tasks/{task_id}/submit-continue",headers=kp.foreign_headers,json=payload)
    assert foreign.status_code in (403,404)
    with database.SessionLocal() as db:
        db.info["tenant_id"]=kp.tenant
        parent=db.query(models.KarbonPlannerWork).one()
        assert parent.due_date.isoformat()==kp.deadline
        assert {x["task_id"] for x in parent.task_links}=={task_id,new_id}
        mappings=db.query(models.KarbonPilotTaskMapping).all()
        assert {m.work_key for m in mappings}=={kp.work}
        assert any(m.task_id==new_id and m.slot.endswith("|cycle|2") for m in mappings)
    board=kp.api.get("/api/planner",headers=kp.headers)
    assert board.status_code==200,board.text
    group=next(w for w in board.json()["work_items"] if w["source"]=="karbon")
    assert group["due_date"]==kp.deadline
    assert {t["task_id"] for t in group["tasks"]}=={task_id,new_id}
    dashboard=kp.api.get("/api/tasks",headers=kp.headers)
    assert dashboard.status_code==200,dashboard.text
    row=next(t for t in dashboard.json() if t["id"]==new_id)
    assert row["execution_date"]==kp.today and row["status"]=="todo"
    assert not kp.api.get(CLOSE+task_id,headers=kp.headers).json()["available"]
    assert close(kp,task_id).status_code==409 and not calls
    assert kp.api.get(CLOSE+new_id,headers=kp.headers).json()["available"]
    submit(kp,new_id)
    assert close(kp,new_id).status_code==200 and len(calls)==1


def test_specialised_task_cannot_be_duplicated():
    session, member, client=seed("tenant_continue_meeting","continuemeeting")
    try:
        old=make_task(session,member,client,"Calendar meeting",status="paused",source_calendar_event_id="event")
        with pytest.raises(HTTPException) as e:
            main.submit_continue(old.id,schemas.TaskSubmit(),member,session)
        assert e.value.status_code==400 and session.query(models.TaskInstance).count()==1
    finally:session.close()
