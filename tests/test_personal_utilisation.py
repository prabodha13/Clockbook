from datetime import date, datetime, timedelta
from fastapi import HTTPException
from fastapi.testclient import TestClient
import pytest
import database, main, models, schemas
from test_additional_admin_permissions import _tenant, _member


def test_opt_in_and_tenant_isolation(monkeypatch):
    s = database.SessionLocal()
    try:
        tenant = _tenant(s, 'tenant_personal_util_test')
        other = _tenant(s, 'tenant_personal_util_other')
        sa = _member(s, tenant.id, 'personal-sa@example.com', 'super_admin')
        admin = _member(s, tenant.id, 'personal-admin@example.com', 'admin')
        staff = _member(s, tenant.id, 'personal-staff@example.com')
        peer = _member(s, tenant.id, 'personal-peer@example.com')
        foreign = _member(s, other.id, 'personal-foreign@example.com')
        s.info['tenant_id'] = tenant.id
        s.info['actor_member_id'] = sa.id
        def fail_leave(*a, **k):
            raise AssertionError('Disabled feature must not calculate capacity')
        monkeypatch.setattr(main, '_personal_utilisation_leave', fail_leave)
        assert main.my_utilisation(staff, s) == {'enabled': False}
        assert main.get_personal_utilisation_visibility(staff.id, sa, s) == {'enabled': False}
        for actor, target, status in [(admin,staff,403),(staff,staff,403),(admin,sa,403),(sa,foreign,404)]:
            for operation in ('get','put'):
                with pytest.raises(HTTPException) as e:
                    if operation == 'get': main.get_personal_utilisation_visibility(target.id, actor, s)
                    else: main.set_personal_utilisation_visibility(target.id, schemas.PersonalUtilisationPreferenceUpdate(enabled=True), actor, s)
                assert e.value.status_code == status
        main.set_personal_utilisation_visibility(staff.id, schemas.PersonalUtilisationPreferenceUpdate(enabled=True), sa, s)
        assert main.get_personal_utilisation_visibility(staff.id, sa, s) == {'enabled':True}
        assert main.my_utilisation(peer, s) == {'enabled':False}
        assert main.my_utilisation(admin, s) == {'enabled':False}
        assert main.my_utilisation(sa, s) == {'enabled':False}
        main.set_personal_utilisation_visibility(staff.id, schemas.PersonalUtilisationPreferenceUpdate(enabled=False), sa, s)
        assert main.my_utilisation(staff, s) == {'enabled':False}
        assert s.query(models.ActivityUtilisationTarget).filter_by(member_id=staff.id).count() == 0
        s.info['tenant_id'] = other.id
        assert main.my_utilisation(foreign, s) == {'enabled':False}
    finally: s.close()


def test_personal_current_day_week_and_existing_report(monkeypatch):
    s = database.SessionLocal()
    try:
        tenant = _tenant(s, 'tenant_personal_util_calc')
        sa = _member(s, tenant.id, 'personal-calc-sa@example.com', 'super_admin')
        staff = _member(s, tenant.id, 'personal-calc-staff@example.com')
        peer = _member(s, tenant.id, 'personal-calc-peer@example.com')
        s.info['tenant_id'] = tenant.id
        s.info['actor_member_id'] = sa.id
        staff.timezone_name = 'UTC'; staff.weekly_capacity_hours = 40; staff.capacity_effective_from = date(2025,1,1)
        s.commit()
        s.info['tenant_id'] = tenant.id
        class Frozen(datetime):
            @classmethod
            def utcnow(cls): return cls(2026,12,9,12,0)  # Wednesday
        monkeypatch.setattr(main, 'datetime', Frozen)
        monday = date(2026,12,7); tuesday = date(2026,12,8); wednesday = date(2026,12,9)
        leave = {staff.id:{tuesday.isoformat():14400}}
        monkeypatch.setattr(main, '_calamari_daily_adjustments', lambda *a, **k:(leave, {'connected':True,'warnings':[]}))
        main._personal_leave_cache.clear()
        main.set_personal_utilisation_visibility(staff.id, schemas.PersonalUtilisationPreferenceUpdate(enabled=True), sa, s)
        main.update_activity_utilisation(staff.id, schemas.ActivityUtilisationUpdate(effective_from=monday, percentage=90, billable_percentage=60), sa, s)
        main.update_activity_utilisation(staff.id, schemas.ActivityUtilisationUpdate(effective_from=wednesday, percentage=80, billable_percentage=50), sa, s)
        client = models.Client(tenant_id=tenant.id, name='Personal calculation client')
        s.add(client); s.flush()
        s.add(models.TaskTypeOption(tenant_id=tenant.id,name='Chargeable',is_billable=True))
        def task(owner, start, end, task_type, **kwargs):
            s.add(models.TaskInstance(tenant_id=tenant.id, client_id=client.id, client_name=client.name,
                owner_id=owner.id,name='Private task',task_type=task_type,segments=[{'start':start,'end':end}], **kwargs))
        task(staff,'2026-12-07T09:00:00','2026-12-07T13:00:00','Chargeable',adjusted_seconds=10800)
        task(staff,'2026-12-08T09:00:00','2026-12-08T11:00:00','Nonbillable')
        task(staff,'2026-12-09T09:00:00',None,'Chargeable',status='running')
        task(peer,'2026-12-09T01:00:00','2026-12-09T11:00:00','Chargeable')
        s.commit()
        result = main.my_utilisation(staff,s)
        assert set(result) == {'enabled','today','week','capacity_may_be_incomplete','day_closed'}
        assert result['enabled'] and not result['capacity_may_be_incomplete']
        today = result['today']; week = result['week']
        assert today['overall']['actual_seconds'] == 10800
        assert today['overall']['target_seconds'] == 23040
        assert today['overall']['utilisation'] == 37.5
        assert today['billable']['target_seconds'] == 14400
        assert week['overall']['actual_seconds'] == 28800
        assert week['overall']['target_seconds'] == 61920
        assert week['overall']['utilisation'] == 40.0
        assert week['billable']['actual_seconds'] == 21600
        assert week['billable']['target_seconds'] == 40320
        assert week['billable']['target_achieved'] == 53.6
        assert 'Private task' not in str(result) and staff.id not in str(result) and peer.id not in str(result)
        # Historical report still excludes Wednesday, using the same daily primitives.
        report = main.activity_time_trends(monday,wednesday,staff.id,None,sa,s)
        assert len(report['rows']) == 2
        assert sum(r['recorded_seconds'] for r in report['rows']) == week['overall']['actual_seconds']-today['overall']['actual_seconds']
        assert sum(r['capacity_seconds'] for r in report['rows']) == 43200
        assert sum(r['billable_seconds'] for r in report['rows']) == week['billable']['actual_seconds']-today['billable']['actual_seconds']
        assert sum(r['target_seconds'] for r in report['rows']) == week['overall']['target_seconds']-today['overall']['target_seconds']
        # Visibility management is independent of targets and doesn't grant a report permission.
        with pytest.raises(HTTPException) as e: main.activity_time_trends(monday,wednesday,None,None,staff,s)
        assert e.value.status_code == 403
    finally:
        main._personal_leave_cache.clear()
        s.close()


def test_partial_targets_no_capacity_and_over_target():
    summary = main._personal_utilisation_summary([
        {'capacity':28800,'recorded':36000,'target':28800,'billable':18000,'billable_target':14400},
        {'capacity':28800,'recorded':14400,'target':28800,'billable':14400,'billable_target':None},
        {'capacity':0,'recorded':50000,'target':0,'billable':50000,'billable_target':0},
    ])
    assert summary['overall']['actual_seconds'] == 50400
    assert summary['billable']['actual_seconds'] == 32400
    assert summary['billable']['progress_seconds'] == 18000
    assert summary['billable']['target_achieved'] == 125
    assert summary['partial_billable_target']
    zero = main._personal_utilisation_summary([{'capacity':0,'recorded':300,'target':0,'billable':300,'billable_target':None}])
    assert zero['overall']['utilisation'] is None and not zero['has_capacity'] and zero['billable'] is None


def test_http_session_scope_rejects_other_members_and_tenants(monkeypatch):
    s = database.SessionLocal()
    try:
        tenant = _tenant(s, 'tenant_personal_http')
        other = _tenant(s, 'tenant_personal_http_other')
        sa = _member(s, tenant.id, 'personal-http-sa@example.com', 'super_admin')
        admin = _member(s, tenant.id, 'personal-http-admin@example.com', 'admin')
        staff = _member(s, tenant.id, 'personal-http-staff@example.com')
        foreign = _member(s, other.id, 'personal-http-foreign@example.com')
        s.info['tenant_id'] = tenant.id
        s.info['actor_member_id'] = sa.id
        main.set_personal_utilisation_visibility(staff.id, schemas.PersonalUtilisationPreferenceUpdate(enabled=True), sa, s)
        staff_id, admin_id, sa_id, foreign_id = staff.id, admin.id, sa.id, foreign.id
        tenant_id, other_id = tenant.id, other.id
        for actor, token in [(sa,'personal-http-sa-token'),(admin,'personal-http-admin-token'),(staff,'personal-http-staff-token'),(foreign,'personal-http-foreign-token')]:
            s.info['tenant_id'] = actor.tenant_id
            s.add(models.Session(tenant_id=actor.tenant_id, token=token, user_id=actor.user_id, member_id=actor.id))
            s.commit()
        monkeypatch.setattr(main, '_personal_utilisation_leave', lambda *a,**k: ({}, False))
        client = TestClient(main.app)
        def headers(role): return {'Authorization':f'Bearer personal-http-{role}-token'}
        assert client.get('/api/my-utilisation').status_code == 401
        own = client.get('/api/my-utilisation', headers=headers('staff'))
        assert own.status_code == 200 and own.json()['enabled'] is True
        spoof = client.get('/api/my-utilisation', params={'member_id':foreign_id,'tenant_id':other_id},headers=headers('staff'))
        assert spoof.json() == own.json()
        assert client.get('/api/my-utilisation',params={'member_id':staff_id,'tenant_id':tenant_id},headers=headers('foreign')).json() == {'enabled':False}
        for role in ['staff','admin','foreign']:
            assert client.get(f'/api/activity-utilisation-visibility/{sa_id}',headers=headers(role)).status_code == 403
            assert client.put(f'/api/activity-utilisation-visibility/{staff_id}',json={'enabled':False},headers=headers(role)).status_code == 403
        assert client.put(f'/api/activity-utilisation-visibility/{foreign_id}',json={'enabled':True},headers=headers('sa')).status_code == 404
        assert client.put(f'/api/activity-utilisation-visibility/{staff_id}',json={'enabled':'yes'},headers=headers('sa')).status_code == 422
        assert client.get(f'/api/activity-utilisation-visibility/{staff_id}',headers=headers('sa')).json() == {'enabled':True}
        assert client.put(f'/api/activity-utilisation-visibility/{staff_id}',json={'enabled':False},headers=headers('sa')).status_code == 200
        assert client.get('/api/my-utilisation',headers=headers('staff')).json() == {'enabled':False}
    finally: s.close()
