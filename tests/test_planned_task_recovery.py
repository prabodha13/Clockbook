"""Recovery targets use planned work date, not just the date a task was created."""
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import main
import models
import schemas
import task_continuation
from test_invariants import seed, make_task


@pytest.mark.parametrize("batch", [False, True])
def test_recover_continuation_created_previous_workday(monkeypatch, batch):
    db, member, client = seed(f"tenant_planned_recovery_{batch}", f"plannedrecovery{batch}")
    try:
        member.timezone_name = "Asia/Colombo"
        db.commit()

        # Monday in the employee's timezone; continuation should be queued for Tuesday.
        class Clock(datetime):
            moment = datetime(2026, 12, 21, 8)
            @classmethod
            def utcnow(cls):
                return cls.moment

        monkeypatch.setattr(main, "datetime", Clock)
        monkeypatch.setattr(task_continuation, "datetime", Clock)
        start = Clock.moment - timedelta(hours=1)
        end = start + timedelta(minutes=30)
        original_segments = [{"start": start.isoformat()+"Z", "end": end.isoformat()+"Z"}]
        original = make_task(db, member, client, "Continuation bookkeeping",
                             status="paused", segments=original_segments, created_at=start)
        result = main.submit_continue(original.id, schemas.TaskSubmit(note="Monday's work"), member, db)
        successor = result["continuation"]
        # The model's default created_at uses the system clock, so emulate the
        # actual creation at the frozen submission timestamp in this fixture.
        successor.created_at = Clock.moment
        db.commit()
        assert successor.status == "todo" and successor.segments == []
        assert successor.execution_date.isoformat() == "2026-12-22"

        Clock.moment += timedelta(days=1)
        today = main._utc_naive_to_local(Clock.moment, member).date()
        future = make_task(db, member, client, "Future", execution_date=today+timedelta(days=1),
                           created_at=Clock.moment)
        missed = make_task(db, member, client, "Missed", execution_date=today-timedelta(days=1),
                           created_at=Clock.moment-timedelta(days=1))
        backlog = make_task(db, member, client, "Backlog", plan_for_later=True, created_at=Clock.moment)
        prior_time = make_task(db, member, client, "Prior time", status="paused", execution_date=today,
                               segments=original_segments, created_at=start)

        def recover(task):
            if batch:
                return main.recover_task_time_batch({
                    "allocations": [{"task_id": task.id, "seconds": 300}],
                    "total_seconds": 300,
                    "window_end_at": Clock.moment.isoformat()+"Z",
                }, member, db)[0]
            return main.recover_task_time(task.id, schemas.TaskRecoverTime(seconds=300), member, db)

        for ineligible in (future, missed, backlog, prior_time, original):
            with pytest.raises(HTTPException) as exc:
                recover(ineligible)
            assert exc.value.status_code == 400
            db.rollback()
        recovered = recover(successor)
        assert recovered.id == successor.id
        assert recovered.status == "paused"
        assert recovered.execution_date == today
        assert len(recovered.segments) == 1
        assert recovered.segments[0]["source"] == "forgotten_time_recovery"
        assert recovered.segments[0]["recovered_seconds"] == 300
        db.refresh(original)
        assert original.status == "submitted" and original.segments == original_segments
        assert db.query(models.AuditEvent).filter_by(entity_id=successor.id, action="forgotten_time_recovered").count() == 1
    finally:
        db.close()


def test_recovery_date_uses_employee_timezone_and_legacy_fallback():
    member = SimpleNamespace(timezone_name="Asia/Colombo")
    today = datetime(2026, 12, 22).date()
    old = datetime(2026, 12, 21, 17)
    # 20:00 UTC is already the following day in Colombo.
    local_today = datetime(2026, 12, 21, 20)
    def task(**changes):
        return SimpleNamespace(**{"created_at": old, "execution_date": None,
                                 "segments": [], "plan_for_later": False, **changes})
    eligible = main._task_belongs_to_local_work_date
    assert eligible(task(execution_date=today), member, today)
    assert eligible(task(created_at=local_today), member, today)
    assert eligible(task(segments=[{"start": local_today.isoformat()+"Z"}]), member, today)
    assert not eligible(task(), member, today)
    assert not eligible(task(created_at=local_today, execution_date=today+timedelta(days=1)), member, today)
    assert not eligible(task(created_at=local_today, plan_for_later=True), member, today)
