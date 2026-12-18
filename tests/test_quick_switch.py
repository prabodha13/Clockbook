from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

import main
import models
import schemas
from test_invariants import seed, make_task


def setup(name, role="member"):
    db, member, client = seed("tenant_qs_" + name, "qs_" + name, role)
    member.timezone_name = "UTC"
    session = models.Session(token="qs-token-" + name, tenant_id=member.tenant_id,
                             member_id=member.id, instance_id="browser", last_seen_at=datetime.utcnow())
    db.add(session); db.commit()
    db.info.update(session_token=session.token, clockbook_instance_id="browser")
    return db, member, client, session


def action(task, running=None):
    return schemas.QuickSwitchAction(task_id=task.id, expected_status=task.status,
        expected_segment_start=task.segments[-1]["start"] if task.segments else None,
        expected_running_id=running.id if running else None,
        expected_running_segment_start=running.segments[-1]["start"] if running and running.segments else None)


def test_switch_is_atomic_and_replay_is_rejected():
    db, member, client, _ = setup("switch")
    try:
        a = make_task(db, member, client, "A", execution_date=datetime.utcnow().date())
        b = make_task(db, member, client, "B", execution_date=datetime.utcnow().date())
        main.quick_switch_action(action(a), member, db)
        payload = action(b, a)
        main.quick_switch_action(payload, member, db)
        db.refresh(a); db.refresh(b)
        assert a.status == "paused" and a.segments[-1]["end"]
        assert b.status == "running"
        assert db.query(models.ClockStartEvent).filter_by(task_id=b.id).count() == 1
        with pytest.raises(HTTPException) as exc:
            main.quick_switch_action(payload, member, db)
        assert exc.value.status_code == 409
        main.quick_switch_action(action(b, b), member, db)
        db.refresh(b)
        assert b.status == "paused"
    finally:
        db.close()


def test_rejects_other_owner_even_for_privileged_member():
    db, member, client, _ = setup("owned", "super_admin")
    try:
        colleague = models.Member(tenant_id=member.tenant_id, name="Other employee", role="member")
        db.add(colleague); db.commit()
        other = make_task(db, colleague, client, "Other", execution_date=datetime.utcnow().date())
        with pytest.raises(HTTPException) as exc:
            main.quick_switch_action(action(other), member, db)
        assert exc.value.status_code == 404 and other.status == "todo"
    finally:
        db.close()


def test_stale_and_unbound_session_rejected():
    db, member, client, session = setup("session")
    try:
        task = make_task(db, member, client, "A", execution_date=datetime.utcnow().date())
        db.info["clockbook_instance_id"] = "other"
        with pytest.raises(HTTPException) as exc:
            main.quick_switch_action(action(task), member, db)
        assert exc.value.status_code == 409
        db.info["clockbook_instance_id"] = "browser"
        session.last_seen_at = datetime.utcnow() - timedelta(minutes=2)
        db.commit()
        with pytest.raises(HTTPException) as exc:
            main.quick_switch_action(action(task), member, db)
        assert exc.value.status_code == 409 and task.status == "todo"
    finally:
        db.close()


def test_plan_metric_prior_day_and_changed_active_timer():
    db, member, client, _ = setup("eligibility")
    try:
        today = datetime.utcnow().date()
        future = make_task(db, member, client, "Future", execution_date=today+timedelta(days=1))
        metric = make_task(db, member, client, "Metric", execution_date=today, tracks_number_label="Bills")
        old = datetime.utcnow() - timedelta(days=2)
        prior = make_task(db, member, client, "Old", status="paused",
                          segments=[{"start":old.isoformat()+"Z","end":(old+timedelta(minutes=1)).isoformat()+"Z"}])
        active = make_task(db, member, client, "Active", execution_date=today)
        target = make_task(db, member, client, "Target", execution_date=today)
        main.quick_switch_action(action(active),member,db)
        for t in (future, metric, prior):
            with pytest.raises(HTTPException):
                main.quick_switch_action(action(t,active),member,db)
            db.refresh(active)
            assert active.status == "running"
        with pytest.raises(HTTPException) as exc:
            main.quick_switch_action(action(target),member,db)
        assert exc.value.status_code == 409
        assert target.status == "todo"
    finally:
        db.close()


def test_payload_rejects_retrospective_and_management_fields():
    for key in ("start_at","end_at","start_count","owner_id","action","role"):
        with pytest.raises(ValidationError):
            schemas.QuickSwitchAction(task_id="task",expected_status="paused",**{key:"invalid"})


def test_disabled_and_cross_tenant_requests_are_rejected(monkeypatch):
    db, member, client, _ = setup("scope")
    foreign_db, foreign_member, foreign_client, _ = setup("foreign")
    try:
        own = make_task(db, member, client, "Own", execution_date=datetime.utcnow().date())
        other = make_task(foreign_db, foreign_member, foreign_client, "Foreign", execution_date=datetime.utcnow().date())
        with pytest.raises(HTTPException) as exc:
            main.quick_switch_action(action(other), member, db)
        assert exc.value.status_code == 404
        monkeypatch.setenv("CLOCKBOOK_QUICK_SWITCH_DISABLED", "1")
        with pytest.raises(HTTPException) as exc:
            main.quick_switch_action(action(own), member, db)
        assert exc.value.status_code == 503 and own.status == "todo"
    finally:
        db.close()
        foreign_db.close()
