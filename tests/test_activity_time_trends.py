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
    assert inactivity_day([event('a',8,90)],{},d,zone)==(1800,0)
    assert inactivity_day([event('a',14,90)],{'a':1800},d,zone)==(0,0)
    assert inactivity_day([event('a',10,90)],{},d,zone)==(1800,0)
    assert inactivity_day([event('a',10,30)],{},d,zone)==(0,0)


def test_partial_leave_windows_and_lunch():
    from datetime import time, timedelta
    from activity_trends import bounds, leave_interval, partial_day_schedule
    zone=zone_for(SimpleNamespace(timezone_name='Asia/Colombo'))
    d=date(2025,11,24)
    def at(hour, minute=0):
        return bounds(d,zone,time(hour,minute))[0]
    def event(id, a, b, kind='away'):
        return SimpleNamespace(id=id,kind=kind,started_at=a,ended_at=b)
    full=8*3600
    # AM/PM half days: a four-hour working window, no lunch deduction.
    for leave, expected in [((at(9),at(13)),(at(14),at(18))),((at(14),at(18)),(at(9),at(13))),((at(9),at(14)),(at(14),at(18)))]:
        windows,lunch=partial_day_schedule(d,zone,full,4*3600,[leave])
        assert windows==[expected] and lunch==0
        events=[event('leave',*leave),event('work',expected[0],expected[0]+timedelta(minutes=12),'screen_locked')]
        assert inactivity_day(events,{},d,zone,windows=windows,lunch_seconds=lunch)==(720,720)
        assert inactivity_day(events[:1],{},d,zone,windows=windows,lunch_seconds=lunch)==(0,0)
    # Two-hour leave: exclude its exact interval, retain 60 minutes lunch.
    windows,lunch=partial_day_schedule(d,zone,full,6*3600,[(at(10),at(12))])
    assert windows==[(at(9),at(10)),(at(12),at(18))] and lunch==3600
    events=[event('leave',at(10),at(12)),event('break',at(13),at(14)),event('away',at(15),at(15,30))]
    assert inactivity_day(events,{},d,zone,windows=windows,lunch_seconds=lunch)==(1800,0)
    assert partial_day_schedule(d,zone,full,4*3600,[None]) is None
    assert partial_day_schedule(d,zone,full,6*3600,[(at(10),at(11))]) is None
    assert partial_day_schedule(d,zone,full,4*3600,[(at(11),at(15))]) is None
    assert leave_interval({'startTime':'2025-11-24T09:00:00+05:30','endTime':'2025-11-24T13:00:00+05:30'})==(at(9),at(13))
    assert leave_interval({'startTime':'2025-11-24T09:00:00','endTime':'2025-11-24T13:00:00','timeZone':'Asia/Colombo'})==(at(9),at(13))
    assert leave_interval({'startTime':'2025-11-24T09:00:00','endTime':'2025-11-24T13:00:00'}) is None


def test_report_partial_leave_from_calamari(monkeypatch):
    from datetime import time, timedelta
    from activity_trends import bounds
    s=database.SessionLocal()
    try:
        t=_tenant(s,'tenant_activity_leave_test')
        sa=_member(s,t.id,'leave-sa@example.com','super_admin')
        staff=_member(s,t.id,'leave-staff@example.com')
        staff.weekly_capacity_hours=40; staff.timezone_name='Asia/Colombo'; staff.capacity_effective_from=date(2025,1,1); s.commit()
        zone=zone_for(staff)
        d=date(2025,11,24)
        def at(day,h,m=0): return bounds(day,zone,time(h,m))[0]
        def absence(day, amount, start=None, end=None):
            row={'employeeEmail':staff.email,'status':'ACCEPTED','absenceCategory':'TIMEOFF','from':str(day),'to':str(day),'entitlementAmountUnit':'HOURS','entitlementAmount':amount}
            if start is not None: row.update(startTime=f'{day}T{start:02}:00:00+05:30',endTime=f'{day}T{end:02}:00:00+05:30')
            return row
        dates=[d+timedelta(days=i) for i in range(4)]
        leaves=[absence(dates[0],4,9,13),absence(dates[1],2,10,12),absence(dates[2],4),absence(dates[3],8)]
        monkeypatch.setattr(main,'_calamari_credentials',lambda db:('mock','key'))
        monkeypatch.setattr(main,'_calamari_post',lambda tenant,key,path,payload:leaves if path=='leave/request/v1/find-advanced' else [])
        for day in dates:
            s.add(models.DailyPresenceEvent(member_id=staff.id,work_date=day,first_seen_at=at(day,9),last_seen_at=at(day,18)))
        for day,start,end in [(dates[0],at(dates[0],9),at(dates[0],13)),(dates[0],at(dates[0],15),at(dates[0],15,12)),(dates[1],at(dates[1],10),at(dates[1],12)),(dates[1],at(dates[1],13),at(dates[1],14)),(dates[1],at(dates[1],15),at(dates[1],15,30))]:
            s.add(models.InactivityEvent(member_id=staff.id,kind='away',started_at=start,ended_at=end,seconds=(end-start).total_seconds()))
        s.commit()
        out=main.activity_time_trends(d,dates[-1],member_id=staff.id,current_member=sa,db=s)
        assert [r['capacity_seconds'] for r in out['rows']]==[14400,21600,14400,0]
        assert [r['inactivity_seconds'] for r in out['rows']]==[720,1800,None,None]
        assert all(r['recorded_seconds']==0 for r in out['rows'])
        assert '_activity_leave_intervals' not in out
        _,meta=main._calamari_daily_adjustments(s,[staff],d,dates[-1])
        assert '_activity_leave_intervals' not in meta
    finally:s.close()


def test_extended_session_report(monkeypatch):
    from datetime import time
    from activity_trends import bounds
    s=database.SessionLocal()
    try:
        t=_tenant(s,'tenant_activity_extended_test')
        sa=_member(s,t.id,'extended-sa@example.com','super_admin')
        staff=_member(s,t.id,'extended-staff@example.com')
        staff.weekly_capacity_hours=40; staff.timezone_name='Asia/Colombo'; staff.capacity_effective_from=date(2025,1,1); s.commit()
        d=date(2025,11,24); zone=zone_for(staff)
        def at(h,m=0): return bounds(d,zone,time(h,m))[0]
        monkeypatch.setattr(main,'_calamari_daily_adjustments',lambda *a,**k: ({},{'connected':True,'warnings':[]}))
        s.add(models.DailyPresenceEvent(member_id=staff.id,work_date=d,first_seen_at=at(8),last_seen_at=at(18,27)))
        for a,b in [(at(7),at(7,30)),(at(8,10),at(8,19)),(at(12),at(13)),(at(15),at(15,10)),(at(18,22),at(18,26)),(at(19),at(19,30))]:
            s.add(models.InactivityEvent(member_id=staff.id,kind='screen_locked',started_at=a,ended_at=b,seconds=(b-a).total_seconds()))
        s.commit()
        row=main.activity_time_trends(d,d,member_id=staff.id,current_member=sa,db=s)['rows'][0]
        assert row['inactivity_seconds']==23*60 and row['locked_seconds']==23*60
        assert row['capacity_seconds']==28800 and row['target_seconds']==28800
    finally: s.close()


def test_extended_verified_leave_session():
    from datetime import time
    from activity_trends import bounds, partial_day_schedule, session_windows
    d=date(2025,11,24); zone=zone_for(SimpleNamespace(timezone_name='Asia/Colombo'))
    def at(h,m=0): return bounds(d,zone,time(h,m))[0]
    leaves=[(at(9),at(13))]
    schedule,lunch=partial_day_schedule(d,zone,28800,14400,leaves)
    windows=session_windows(d,zone,(at(14),at(19)),schedule,leaves)
    assert lunch==0
    assert windows==[(at(14),at(18)),(at(18),at(19))]
    e=SimpleNamespace(id='late',kind='screen_locked',started_at=at(18,20),ended_at=at(18,40))
    assert inactivity_day([e],{},d,zone,windows=windows,lunch_seconds=lunch)==(1200,1200)
    assert partial_day_schedule(d,zone,28800,14400,[None]) is None


def test_billable_report_reconciles_adjusted_time(monkeypatch):
    s=database.SessionLocal()
    try:
        t=_tenant(s,'tenant_activity_billing_test')
        sa=_member(s,t.id,'billing-sa@example.com','super_admin')
        staff=_member(s,t.id,'billing-staff@example.com')
        staff.weekly_capacity_hours=40; staff.timezone_name='Asia/Colombo'; staff.capacity_effective_from=date(2025,1,1)
        c=models.Client(name='Test client'); s.add(c); s.flush()
        s.add_all([models.TaskTypeOption(name='Client work',is_billable=True),models.TaskTypeOption(name='Billable: internal',is_billable=False)])
        for name,adjusted in [('Client work',4200),('Billable: internal',6000),('Unknown',5400),('Billable: legacy',5400),('Non-billable: Colleague Support',5400)]:
            s.add(models.TaskInstance(client_id=c.id,client_name=c.name,name=name,task_type=name,owner_id=staff.id,segments=[{'start':'2025-11-24T04:00:00Z','end':'2025-11-24T05:00:00Z'},{'start':'2025-11-24T05:00:00Z','end':'2025-11-24T05:30:00Z','source':'forgotten_time_recovery'}],adjusted_seconds=adjusted,reduction_work_date=date(2025,11,24)))
        s.commit()
        monkeypatch.setattr(main,'_calamari_daily_adjustments',lambda *a,**k: ({},{'connected':True,'warnings':[]}))
        d=date(2025,11,24)
        r=main.activity_time_trends(d,d,member_id=staff.id,current_member=sa,db=s)['rows'][0]
        assert r['billable_seconds']==9600
        assert r['non_billable_seconds']==11400
        assert r['unclassified_seconds']==5400
        assert r['recorded_seconds']==26400
        assert r['recorded_seconds']==r['billable_seconds']+r['non_billable_seconds']+r['unclassified_seconds']
        assert r['manual_seconds']==600 and r['recovered_seconds']==9000
        assert r['target_seconds']==28800
    finally: s.close()


@pytest.mark.parametrize("name", ["Non-billable: Colleague Support", " Helping/Training ", "Helping", "Learning & Development", "Non-billable: Colleague Meeting"])
def test_builtin_non_billable_classification(name):
    from activity_trends import billing_slot
    assert billing_slot(name, {}) == 1
    assert billing_slot(name, {name.strip(): True}) == 1
    assert not main._insights_is_billable(SimpleNamespace(task_type=name), {})


def test_unknown_billing_remains_unclassified():
    from activity_trends import billing_slot
    assert billing_slot('Unknown', {}) == 2
    assert billing_slot(None, {}) == 2
    assert billing_slot('Billable: legacy', {}) == 0
    assert billing_slot('Billable: legacy', {'Billable: legacy': False}) == 1
    assert billing_slot('Custom', {'Custom': True}) == 0
