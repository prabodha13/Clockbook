from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
import main
import schemas
from test_invariants import seed, make_task


def segment(start, end, **extra):
    return {'start': start.isoformat() + 'Z', 'end': end.isoformat() + 'Z' if end else None, **extra}


@pytest.mark.parametrize('zone,now,start,end,expected', [
    ('Asia/Colombo', datetime(2026,12,15,4), datetime(2026,12,14,19), datetime(2026,12,14,20), False),
    ('Asia/Colombo', datetime(2026,12,15,4), datetime(2026,12,14,18), datetime(2026,12,14,19), True),
    ('UTC', datetime(2026,12,15,4), datetime(2026,12,14,23), datetime(2026,12,15,1), True),
    ('UTC', datetime(2026,12,15,4), datetime(2026,12,14,23), datetime(2026,12,14,23), False),
    ('UTC', datetime(2026,12,15,4), datetime(2026,12,15,1), datetime(2026,12,15,2), False),
    ('America/New_York', datetime(2026,12,15,7), datetime(2026,12,15,2), datetime(2026,12,15,3), True),
    ('Europe/Dublin', datetime(2026,7,14,1), datetime(2026,7,13,23), datetime(2026,7,14,0), False),
    ('UTC', datetime(2026,12,15,4), datetime(2026,12,11,10), datetime(2026,12,11,11), True),
])
def test_local_day_classification(zone, now, start, end, expected):
    assert main._has_prior_day_recorded_time([segment(start,end)], SimpleNamespace(timezone_name=zone), now) is expected


def test_previous_day_rejected_without_mutating_task_or_active_timer():
    db, member, client = seed('tenant_daily_guard', 'dailyguard')
    try:
        member.timezone_name = 'UTC'; db.commit()
        old = datetime.utcnow() - timedelta(days=2)
        segments = [segment(old, old + timedelta(minutes=20), source='forgotten_time_recovery')]
        stale = make_task(db, member, client, 'Previous work', status='paused', segments=segments, tracks_number_label='Bills')
        active = make_task(db, member, client, 'Current work')
        main.start_task(active.id, schemas.TaskStart(), member, db)
        with pytest.raises(HTTPException) as exc:
            main.start_task(stale.id, schemas.TaskStart(start_count=5), member, db)
        assert exc.value.status_code == 409 and 'previous day' in exc.value.detail
        db.refresh(stale); db.refresh(active)
        assert stale.status == 'paused' and stale.segments == segments and stale.start_count is None
        assert active.status == 'running' and active.segments[-1]['end'] is None
    finally:
        db.close()


def test_old_unstarted_task_and_same_day_resume_are_allowed():
    db, member, client = seed('tenant_daily_allow', 'dailyallow')
    try:
        member.timezone_name = 'UTC'; db.commit()
        task = make_task(db, member, client, 'Old unstarted', created_at=datetime.utcnow()-timedelta(days=5))
        assert main.start_task(task.id, schemas.TaskStart(), member, db).status == 'running'
        main.pause_task(task.id, schemas.TaskPause(), member, db)
        assert main.start_task(task.id, schemas.TaskStart(), member, db).status == 'running'
        assert len(task.segments) == 2
        assert main.start_task(task.id, schemas.TaskStart(), member, db).status == 'running'
        assert len(task.segments) == 2
    finally:
        db.close()
