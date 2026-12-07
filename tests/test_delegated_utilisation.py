from datetime import date
import pytest
from fastapi import HTTPException
import main, models, schemas, database
from test_additional_admin_permissions import _tenant, _member


def test_delegated_targets_scope_and_demo(monkeypatch):
    s = database.SessionLocal()
    try:
        t = _tenant(s, 'tenant_delegated_utilisation')
        p1, p2 = models.Pod(name='A'), models.Pod(name='B')
        s.add_all([p1,p2]); s.commit()
        sa = _member(s,t.id,'du-sa@example.com','super_admin',p1.id)
        admin = _member(s,t.id,'du-admin@example.com','admin',p1.id)
        staff = _member(s,t.id,'du-staff@example.com','member',p1.id)
        outside = _member(s,t.id,'du-out@example.com','member',p2.id)
        unassigned = _member(s,t.id,'du-unassigned@example.com','member')
        other_sa = _member(s,t.id,'du-other-sa@example.com','super_admin',p2.id)
        other = _tenant(s,'tenant_delegated_utilisation_other')
        foreign = _member(s,other.id,'du-foreign@example.com')
        s.info['tenant_id']=t.id; s.info['actor_member_id']=sa.id
        day=date(2025,11,24)
        payload=schemas.ActivityUtilisationUpdate(effective_from=day,percentage=100,billable_percentage=80)
        for m in [sa,admin,staff,outside,unassigned,other_sa]: main.update_activity_utilisation(m.id,payload,current_member=sa,db=s)
        with pytest.raises(HTTPException): main.activity_utilisation_settings(current_member=admin,db=s)
        main.update_member_additional_permissions(admin.id,schemas.MemberAdditionalPermissionsUpdate(permissions=[main.PERMISSION_MANAGE_UTILISATION],expected_version=admin.version),current_member=sa,db=s)
        s.info['actor_member_id']=admin.id
        assert {r['member_id'] for r in main.activity_utilisation_settings(current_member=admin,db=s)}=={staff.id}
        assert {r['member_id'] for r in main.activity_utilisation_settings(current_member=admin,db=s,demo_admin=True)}=={staff.id}
        assert {r['member_id'] for r in main.activity_utilisation_settings(current_member=sa,db=s,demo_admin=True)}=={sa.id,admin.id,staff.id,outside.id,unassigned.id}
        for m in [sa,admin,outside,unassigned,other_sa,foreign]:
            for fn in [lambda: main.update_activity_utilisation(m.id,payload,current_member=admin,db=s),lambda: main.delete_activity_utilisation(m.id,day,current_member=admin,db=s),lambda: main.get_personal_utilisation_visibility(m.id,current_member=admin,db=s),lambda: main.set_personal_utilisation_visibility(m.id,schemas.PersonalUtilisationPreferenceUpdate(enabled=True),current_member=admin,db=s)]:
                with pytest.raises(HTTPException) as e: fn()
                assert e.value.status_code in (403,404)
        main.update_activity_utilisation(staff.id,schemas.ActivityUtilisationUpdate(effective_from=day,percentage=95,billable_percentage=75),current_member=admin,db=s)
        assert main.set_personal_utilisation_visibility(staff.id,schemas.PersonalUtilisationPreferenceUpdate(enabled=True),current_member=admin,db=s)['enabled']
        assert main.get_personal_utilisation_visibility(staff.id,current_member=admin,db=s)['enabled']
        assert main.delete_activity_utilisation(staff.id,day,current_member=admin,db=s)['deleted']
        assert s.query(models.AuditEvent).filter_by(actor_member_id=admin.id,entity_type='ActivityUtilisationTarget',action='delete').count()==1
        with pytest.raises(HTTPException): main.activity_time_trends(day,day,current_member=admin,db=s)
        monkeypatch.setattr(main,'_calamari_daily_adjustments',lambda *a,**k: ({},{'connected':True,'warnings':[]}))
        assert {m['id'] for m in main.activity_time_trends(day,day,current_member=sa,db=s,demo_admin=True)['members']}=={admin.id,staff.id}
        main.update_member_additional_permissions(admin.id,schemas.MemberAdditionalPermissionsUpdate(permissions=[main.PERMISSION_ACTIVITY_TRENDS],expected_version=admin.version),current_member=sa,db=s)
        with pytest.raises(HTTPException): main.activity_utilisation_settings(current_member=admin,db=s)
        assert {m['id'] for m in main.activity_time_trends(day,day,current_member=admin,db=s)['members']}=={admin.id,staff.id}
    finally: s.close()


def test_admin_target_management_hierarchy():
    s = database.SessionLocal()
    try:
        t = _tenant(s, 'tenant_utilisation_hierarchy')
        other = _tenant(s, 'tenant_utilisation_hierarchy_foreign')
        p1, p2 = models.Pod(name='Hierarchy A'), models.Pod(name='Hierarchy B')
        s.add_all([p1,p2]); s.commit()
        sa = _member(s,t.id,'hier-sa@example.com','super_admin',p1.id)
        restricted = _member(s,t.id,'hier-restricted@example.com','admin',p1.id)
        peer = _member(s,t.id,'hier-peer@example.com','admin',p1.id)
        unrestricted = _member(s,t.id,'hier-unrestricted@example.com','admin')
        staff = _member(s,t.id,'hier-staff@example.com','member',p1.id)
        outside = _member(s,t.id,'hier-outside@example.com','member',p2.id)
        foreign = _member(s,other.id,'hier-foreign@example.com')
        s.info['tenant_id']=t.id; s.info['actor_member_id']=sa.id
        day=date(2025,11,24)
        payload=schemas.ActivityUtilisationUpdate(effective_from=day,percentage=100,billable_percentage=80)
        all_local=[sa,restricted,peer,unrestricted,staff,outside]
        for m in all_local: main.update_activity_utilisation(m.id,payload,current_member=sa,db=s)
        def grant(actor, permissions):
            s.info['actor_member_id']=sa.id
            main.update_member_additional_permissions(actor.id,schemas.MemberAdditionalPermissionsUpdate(permissions=permissions,expected_version=actor.version),current_member=sa,db=s)
        def verify(actor, allowed):
            s.info['actor_member_id']=actor.id
            ids={m.id for m in allowed}
            assert {r['member_id'] for r in main.activity_utilisation_settings(current_member=actor,db=s)} == ids
            for target in all_local+[foreign]:
                if target.id in ids:
                    main.update_activity_utilisation(target.id,payload,current_member=actor,db=s)
                    main.set_personal_utilisation_visibility(target.id,schemas.PersonalUtilisationPreferenceUpdate(enabled=True),current_member=actor,db=s)
                    assert main.get_personal_utilisation_visibility(target.id,current_member=actor,db=s)['enabled']
                    main.delete_activity_utilisation(target.id,day,current_member=actor,db=s)
                    main.update_activity_utilisation(target.id,payload,current_member=actor,db=s)
                else:
                    for fn in [lambda: main.update_activity_utilisation(target.id,payload,current_member=actor,db=s),lambda: main.delete_activity_utilisation(target.id,day,current_member=actor,db=s),lambda: main.get_personal_utilisation_visibility(target.id,current_member=actor,db=s),lambda: main.set_personal_utilisation_visibility(target.id,schemas.PersonalUtilisationPreferenceUpdate(enabled=True),current_member=actor,db=s)]:
                        with pytest.raises(HTTPException) as e: fn()
                        assert e.value.status_code in (403,404)
        grant(restricted,[main.PERMISSION_MANAGE_UTILISATION,main.PERMISSION_MANAGE_SUPER_ADMINS])
        verify(restricted,[staff])
        grant(unrestricted,[main.PERMISSION_MANAGE_UTILISATION])
        verify(unrestricted,[restricted,peer,unrestricted,staff,outside])
        grant(unrestricted,[main.PERMISSION_MANAGE_UTILISATION,main.PERMISSION_MANAGE_SUPER_ADMINS])
        verify(unrestricted,all_local)
        grant(unrestricted,[main.PERMISSION_MANAGE_SUPER_ADMINS])
        with pytest.raises(HTTPException): main.update_activity_utilisation(sa.id,payload,current_member=unrestricted,db=s)
    finally: s.close()
