"""Team View leave status must be tenant/pod scoped and avoid revealing leave reasons."""
import pytest
from fastapi import HTTPException
import database
import main
import models
from test_dashboard_enhancements import people


def test_team_leave_only_visible_admin_pod(monkeypatch):
    db = database.SessionLocal()
    try:
        admin = people(db, "team_leave_scope", role="admin")
        teammate = people(db, "team_leave_scope", role="member")
        outside = people(db, "team_leave_scope", role="other")
        teammate.email = "teammate@example.com"
        outside.email = "outside@example.com"
        admin.pod_id = teammate.pod_id = "pod-a"
        outside.pod_id = "pod-b"
        db.commit()
        monkeypatch.setattr(main, "_calamari_credentials", lambda db: ("test", "key"))
        monkeypatch.setattr(main, "_calamari_post", lambda *a, **k: [
            {"employeeEmail": teammate.email, "status": "APPROVED", "absenceCategory": "TIMEOFF", "from": "2000-01-01", "to": "2100-01-01", "reason": "PRIVATE"},
            {"employeeEmail": outside.email, "status": "APPROVED", "absenceCategory": "TIMEOFF", "from": "2000-01-01", "to": "2100-01-01"},
        ])
        result = main.team_leave_today(current_member=admin, db=db)
        assert result["statuses"][teammate.id] == "on_leave"
        assert outside.id not in result["statuses"]
        assert "PRIVATE" not in str(result)
        with pytest.raises(HTTPException) as exc:
            main.team_leave_today(current_member=teammate, db=db)
        assert exc.value.status_code == 403
    finally:
        db.close()


def test_team_leave_disconnected_is_unknown(monkeypatch):
    db = database.SessionLocal()
    try:
        admin = people(db, "team_leave_disconnected", role="super_admin")
        monkeypatch.setattr(main, "_calamari_credentials", lambda db: None)
        result = main.team_leave_today(current_member=admin, db=db)
        assert result["connected"] is False
        assert result["statuses"][admin.id] == "unknown"
    finally:
        db.close()


@pytest.mark.parametrize('hours,start,end,label', [
    (2, '09:00', '11:00', 'Short leave · First half (2h)'),
    (2, '16:00', '18:00', 'Short leave · Second half (2h)'),
    (4, '09:00', '13:00', 'Half-day leave · First half (4h)'),
    (4, '14:00', '18:00', 'Half-day leave · Second half (4h)'),
    (4, '09:00', '14:00', 'Half-day leave · First half (4h)'),
    (8, None, None, 'Full-day leave (8h)'),
    (4, None, None, 'Half-day leave (4h)'),
    (2, '12:30', '14:30', 'Short leave (2h)'),
])
def test_team_leave_detail(hours, start, end, label):
    from datetime import date
    from types import SimpleNamespace
    member = SimpleNamespace(weekly_capacity_hours=40, timezone_name='Asia/Colombo', work_arrangement='office')
    row = dict(entitlementAmount=hours, entitlementAmountUnit='HOURS', **{'from':'2026-12-08','to':'2026-12-08'})
    if start:
        row.update(startTime=f'2026-12-08T{start}:00', endTime=f'2026-12-08T{end}:00', timeZone='Asia/Colombo')
    assert main._team_leave_detail(member, date(2026,12,8), [row])['label'] == label


def test_team_leave_fraction_and_unknown_schedule():
    from datetime import date
    from types import SimpleNamespace
    member = SimpleNamespace(weekly_capacity_hours=37, timezone_name='Europe/Dublin', work_arrangement='remote')
    row = dict(entitlementAmount=1, entitlementAmountUnit='DAYS', **{'from':'2026-12-08','to':'2026-12-08'})
    assert main._team_leave_detail(member, date(2026,12,8), [row])['label'] == 'Full-day leave (7.4h)'
    row['entitlementAmount'] = 0.5
    assert main._team_leave_detail(member, date(2026,12,8), [row])['label'] == 'Half-day leave (3.7h)'
