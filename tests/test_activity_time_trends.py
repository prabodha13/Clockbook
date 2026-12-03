from datetime import date, datetime
from types import SimpleNamespace
import pytest
from fastapi import HTTPException
import main, models, schemas, database
from activity_trends import task_days, inactivity_day, utilisation_on, zone_for
from test_additional_admin_permissions import _tenant, _member


def test_report_permissions_scope_and_capacity(monkeypatch):
    s=database.SessionLocal()
    try:
        t=_tenant(s,'tenant_activity_trend_test')
        p=models.Pod(name='A'); q=models.Pod(name='B'); s.add_all([p,q]);s.commit()
        sa=_member(s,t.id,'trends-sa@example.com','super_admin')
        admin=_member(s,t.id,'trends-admin@example.com','admin',p.id)
        staff=_member(s,t.id,'trends-staff@example.com','member',p.id)
        other=_member(s,t.id,'trends-other@example.com','member',q.id)
        staff.weekly_capacity_hours=40; staff.timezone_name='Asia/Colombo';staff.capacity_effective_from=date(2024,1,1);s.commit()
        monkeypatch.setattr(main,'_calamari_daily_adjustments',lambda *a,**k: ({},{'connected':True,'warnings':[]}))
        d=date(2025,11,24)
        with pytest.raises(HTTPException) as err: main.activity_time_trends(d,d,current_member=admin,db=s)
        assert err.value.status_code==403
        admin.additional_permissions=[main.PERMISSION_REPORT_HELP];s.commit()
        main.update_member_additional_permissions(admin.id,schemas.MemberAdditionalPermissionsUpdate(permissions=[main.PERMISSION_REPORT_HELP,main.PERMISSION_ACTIVITY_TRENDS],expected_version=admin.version),current_member=sa,db=s)
        assert main.PERMISSION_REPORT_HELP in admin.additional_permissions
        with pytest.raises(HTTPException): main.update_activity_utilisation(staff.id,schemas.ActivityUtilisationUpdate(percentage=80,effective_from=d),current_member=admin,db=s)
        main.update_activity_utilisation(staff.id,schemas.ActivityUtilisationUpdate(percentage=80,effective_from=d),current_member=sa,db=s)
        main.update_activity_utilisation(staff.id,schemas.ActivityUtilisationUpdate(percentage=None,effective_from=date(2025,11,25)),current_member=sa,db=s)
        out=main.activity_time_trends(d,date(2025,11,25),current_member=admin,db=s)
        assert {m['id'] for m in out['members']}=={admin.id,staff.id}
        rows=[r for r in out['rows'] if r['member_id']==staff.id]
        assert [r['target_seconds'] for r in rows]==[23040,28800]
        assert rows[0]['capacity_seconds']==28800
        assert rows[0]['inactivity_seconds'] is None
        assert main.activity_time_trends(d,d,member_id=other.id,current_member=admin,db=s)['rows']==[]
        with pytest.raises(HTTPException): main.activity_time_trends(d,d,current_member=staff,db=s)
    finally: s.close()


def test_recorded_reduction_and_lunch():
    zone=zone_for(SimpleNamespace(timezone_name='Asia/Colombo'))
    d=date(2025,11,24)
    t=SimpleNamespace(segments=[{'start':'2025-11-24T04:00:00Z','end':'2025-11-24T05:00:00Z'},{'start':'2025-11-24T05:00:00Z','end':'2025-11-24T05:30:00Z','source':'forgotten_time_recovery'}],adjusted_seconds=4200,reduction_work_date=d,created_at=None,submitted_at=None)
    days,uncertain=task_days(t,zone,datetime(2025,11,26))
    assert days[d]==[2400,1800,0] and not uncertain
    t.adjusted_seconds=6000
    days,_=task_days(t,zone,datetime(2025,11,26),d)
    assert days[d]==[3600,1800,600]
    event=SimpleNamespace(id='lunch',kind='screen_locked',started_at=datetime(2025,11,24,6,30),ended_at=datetime(2025,11,24,8,0))
    assert inactivity_day([event],{},d,zone)==(1800,1800)


def test_flexible_lunch_allowance():
    from datetime import timedelta
    from activity_trends import bounds
    zone=zone_for(SimpleNamespace(timezone_name='Asia/Colombo'))
    d=date(2025,11,24)
    start,_=bounds(d,zone)
    def event(id, hour, minutes, kind='away'):
        a=start+timedelta(hours=hour)
        return SimpleNamespace(id=id,kind=kind,started_at=a,ended_at=a+timedelta(minutes=minutes))
    for hour in (10,12,14):
        for minutes in (30,45,60,75,120):
            assert inactivity_day([event('a',hour,minutes)],{},d,zone)==(max(0,minutes-60)*60,0)
    assert inactivity_day([event('a',10,40),event('b',14,50,'screen_locked')],{},d,zone)==(1800,1800)
    assert inactivity_day([event('a',10,75,'screen_locked'),event('b',10,60,'screen_locked')],{},d,zone)==(900,900)
    assert inactivity_day([event('a',8,90)],{},d,zone)==(0,0)
    assert inactivity_day([event('a',14,90)],{'a':1800},d,zone)==(0,0)
    assert inactivity_day([event('a',10,90)],{},d,zone)==(1800,0)
    assert inactivity_day([event('a',10,30)],{},d,zone)==(0,0)
