from datetime import date, datetime

import database
import main
import models
from test_additional_admin_permissions import _tenant, _member


def test_trends_presence_matches_audit_without_changing_integrity_allocation(monkeypatch):
    session = database.SessionLocal()
    try:
        tenant = _tenant(session, 'tenant_trends_audit_presence')
        admin = _member(session, tenant.id, 'presence-admin@example.com', 'super_admin')
        staff = _member(session, tenant.id, 'presence-staff@example.com')
        staff.timezone_name = 'UTC'
        staff.weekly_capacity_hours = 40
        staff.capacity_effective_from = date(2024, 1, 1)
        day = date(2025, 11, 24)
        dt = lambda hour: datetime(2025, 11, 24, hour)
        session.add_all([
            models.LoginEvent(member_id=staff.id, created_at=dt(9)),
            models.DailyPresenceEvent(member_id=staff.id, work_date=day, first_seen_at=dt(9), last_seen_at=dt(18)),
            models.ActivePresenceInterval(member_id=staff.id, work_date=day, started_at=dt(9), ended_at=dt(12)),
            models.ActivePresenceInterval(member_id=staff.id, work_date=day, started_at=dt(13), ended_at=dt(17)),
            models.InactivityEvent(member_id=staff.id, kind='screen_locked', started_at=dt(12), ended_at=dt(13), seconds=3600),
        ])
        session.commit()
        monkeypatch.setattr(main, '_calamari_daily_adjustments', lambda *a, **k: ({}, {'connected': True, 'warnings': []}))
        audit = next(r for r in main.audit_activity_summary(str(day), str(day), current_member=admin, db=session) if r['member_id'] == staff.id)
        row = main.activity_time_trends(day, day, member_id=staff.id, current_member=admin, db=session)['rows'][0]
        assert audit['net_first_login_to_shutdown_seconds'] == 8 * 3600
        assert row['active_seconds'] == audit['net_first_login_to_shutdown_seconds']
        assert row['unallocated_seconds'] == 7 * 3600
        assert row['inactivity_seconds'] == 0
        assert row['recorded_seconds'] == 0
        assert row['capacity_seconds'] == 8 * 3600
        assert main._time_integrity_presence_seconds(session, staff, day, datetime.utcnow()) == 7 * 3600
        # Presence without an actual login cannot produce an Audit net session total.
        session.query(models.LoginEvent).filter(models.LoginEvent.member_id == staff.id).delete(synchronize_session=False)
        session.commit()
        missing = main.activity_time_trends(day, day, member_id=staff.id, current_member=admin, db=session)['rows'][0]
        assert missing['active_seconds'] is None
        assert missing['unallocated_seconds'] == 7 * 3600
    finally:
        session.close()
