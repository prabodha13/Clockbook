from datetime import date, datetime
from fastapi.testclient import TestClient
import main, models, schemas, database
from test_additional_admin_permissions import _tenant, _member


def test_team_utilisation_scope_and_personal_parity(monkeypatch):
    s = database.SessionLocal()
    try:
        t = _tenant(s, 'team-util-test')
        foreign_t = _tenant(s, 'team-util-foreign')
        p1, p2 = models.Pod(name='Team A'), models.Pod(name='Team B')
        s.add_all([p1,p2]); s.commit()
        sa = _member(s,t.id,'team-util-sa@example.com','super_admin',p1.id)
        other_sa = _member(s,t.id,'team-util-other-sa@example.com','super_admin',p2.id)
        admin = _member(s,t.id,'team-util-admin@example.com','admin',p1.id)
        unrestricted = _member(s,t.id,'team-util-all@example.com','admin')
        denied = _member(s,t.id,'team-util-denied@example.com','admin')
        staff = _member(s,t.id,'team-util-staff@example.com','member',p1.id)
        outside = _member(s,t.id,'team-util-out@example.com','member',p2.id)
        foreign = _member(s,foreign_t.id,'team-util-foreign@example.com')
        s.info['tenant_id']=t.id; s.info['actor_member_id']=sa.id
        for m in [sa,other_sa,admin,unrestricted,denied,staff,outside]:
            m.timezone_name='UTC'; m.weekly_capacity_hours=40; m.capacity_effective_from=date(2025,1,1)
        s.commit()
        for actor in [unrestricted]:
            main.update_member_additional_permissions(actor.id,schemas.MemberAdditionalPermissionsUpdate(permissions=[main.PERMISSION_ACTIVITY_TRENDS],expected_version=actor.version),current_member=sa,db=s)
        main.update_activity_utilisation(staff.id,schemas.ActivityUtilisationUpdate(effective_from=date(2026,12,7),percentage=100,billable_percentage=80),sa,s)
        main.set_personal_utilisation_visibility(staff.id,schemas.PersonalUtilisationPreferenceUpdate(enabled=True),sa,s)
        c=models.Client(tenant_id=t.id,name='Team calculation'); s.add(c); s.flush()
        s.add(models.TaskTypeOption(tenant_id=t.id,name='Chargeable',is_billable=True))
        s.add(models.TaskInstance(tenant_id=t.id,client_id=c.id,client_name=c.name,owner_id=staff.id,name='Private task',task_type='Chargeable',segments=[{'start':'2026-12-09T09:00:00','end':'2026-12-09T11:00:00'}],adjusted_seconds=10800))
        s.commit()
        class Frozen(datetime):
            @classmethod
            def utcnow(cls): return cls(2026,12,9,12,0)
        monkeypatch.setattr(main,'datetime',Frozen)
        calls=[]
        staff_id=staff.id
        def leave(db,members,start,end):
            calls.append([m.id for m in members]); return {staff_id:{'2026-12-09':14400}}, {'connected':True,'warnings':[]}
        monkeypatch.setattr(main,'_calamari_daily_adjustments',leave)
        main._personal_leave_cache.clear()
        ids={m.id for m in [sa,other_sa,admin,unrestricted,denied,staff,outside]}
        all_data=main.team_utilisation(sa,s)['members']
        assert set(all_data)==ids
        assert len(calls)==1 and set(calls[0])==ids
        assert all_data[staff.id]==main.my_utilisation(staff,s)
        assert all_data[staff.id]['today']['overall']['target_seconds']==14400
        assert all_data[staff.id]['today']['billable']['target_seconds']==11520
        assert all_data[staff.id]['today']['overall']['actual_seconds']==10800
        assert all_data[outside.id]['today']['billable'] is None
        assert main.my_utilisation(outside,s)=={'enabled':False}
        assert set(main.team_utilisation(admin,s)['members'])=={admin.id,staff.id}
        assert set(main.team_utilisation(unrestricted,s)['members'])==ids-{sa.id,other_sa.id}
        assert set(main.team_utilisation(sa,s,True)['members'])=={sa.id,admin.id,staff.id}
        assert len(calls)==1
        assert 'Private task' not in str(all_data)
        for actor,token in [(admin,'team-util-admin-token'),(denied,'team-util-denied-token'),(staff,'team-util-staff-token')]:
            s.add(models.Session(tenant_id=t.id,token=token,user_id=actor.user_id,member_id=actor.id)); s.commit()
        client=TestClient(main.app)
        assert client.get('/api/team/utilisation').status_code==401
        for role in ['staff']:
            assert client.get('/api/team/utilisation?demo_admin=true',headers={'Authorization':f'Bearer team-util-{role}-token'}).status_code==403
        assert client.get('/api/team/utilisation?demo_admin=true',headers={'Authorization':'Bearer team-util-denied-token'}).status_code==200
        assert set(main.team_utilisation(denied,s)['members'])==ids-{sa.id,other_sa.id}
        assert client.get('/api/reports/activity-time-trends',params={'date_from':'2026-12-09','date_to':'2026-12-09'},headers={'Authorization':'Bearer team-util-denied-token'}).status_code==403
        response=client.get('/api/team/utilisation',params={'tenant_id':foreign_t.id,'member_id':outside.id},headers={'Authorization':'Bearer team-util-admin-token'})
        assert response.status_code==200 and set(response.json()['members'])=={admin.id,staff.id}
    finally:
        main._personal_leave_cache.clear(); s.close()


def test_variance_day_closed_conservative():
    from types import SimpleNamespace
    member = SimpleNamespace(timezone_name='Asia/Colombo', work_arrangement='office')
    assert not main._utilisation_day_closed(member, datetime(2026,12,7,12,29), 28800, False)
    assert main._utilisation_day_closed(member, datetime(2026,12,7,12,30), 28800, False)
    assert not main._utilisation_day_closed(member, datetime(2026,12,7,12,30), 14400, False)
    assert not main._utilisation_day_closed(member, datetime(2026,12,7,12,30), 28800, True)
    assert not main._utilisation_day_closed(member, datetime(2026,12,12,12,30), 28800, False)
    member.work_arrangement='remote'
    assert not main._utilisation_day_closed(member, datetime(2026,12,7,12,30), 28800, False)
    member.work_arrangement='office'; member.timezone_name='Europe/Dublin'
    assert not main._utilisation_day_closed(member, datetime(2026,12,7,20), 28800, False)
