from fastapi.testclient import TestClient

import database
import main
import models
from test_additional_admin_permissions import _member, _tenant


def test_workspace_recovery_notification_permissions_policy_and_audit():
    with database.SessionLocal() as db:
        a = _tenant(db, 'recovery-notification-a')
        sa = _member(db, a.id, 'recovery-sa@example.com', 'super_admin')
        admin = _member(db, a.id, 'recovery-admin@example.com', 'admin')
        staff = _member(db, a.id, 'recovery-staff@example.com', 'member')
        b = _tenant(db, 'recovery-notification-b')
        other = _member(db, b.id, 'recovery-other@example.com', 'super_admin')
        for member, token in [(sa,'recovery-sa'),(admin,'recovery-admin'),(staff,'recovery-staff'),(other,'recovery-other')]:
            db.info['tenant_id'] = member.tenant_id
            db.add(models.Session(token=token, user_id=member.user_id, member_id=member.id))
            db.commit()
        db.info['tenant_id'] = a.id
        member_id=admin.id
        staff_id=staff.id
        version=admin.version
        staff_version=staff.version

        http=TestClient(main.app)
        settings='/api/recovery-notifications/settings'
        policy='/api/recovery-notifications/policy'
        auth=lambda token: {'Authorization': 'Bearer '+token}
        sa_h,admin_h,staff_h,other_h=map(auth,('recovery-sa','recovery-admin','recovery-staff','recovery-other'))
        assert http.get(settings).status_code==401
        assert http.get(policy).status_code==401
        assert http.get(settings,headers=sa_h).json()=={'repeat_minutes':1,'version':0}
        assert http.get(policy,headers=staff_h).json()=={'repeat_minutes':1}
        for denied in (admin_h,staff_h):
            assert http.get(settings,headers=denied).status_code==403
            assert http.put(settings,headers=denied,json={'repeat_minutes':5,'expected_version':0}).status_code==403
        perm=main.PERMISSION_MANAGE_RECOVERY_NOTIFICATIONS
        # The existing super-admin-only grant mechanism handles the new permission.
        grant=lambda mid,v,permissions,headers: http.patch('/api/members/'+mid+'/additional-permissions',
            headers=headers,json={'permissions':permissions,'expected_version':v})
        assert grant(member_id,version,[perm],admin_h).status_code==403
        assert grant(staff_id,staff_version,[perm],sa_h).status_code==400
        result=grant(member_id,version,[perm],sa_h)
        assert result.status_code==200,result.text
        assert http.get(settings,headers=admin_h).status_code==200
        for invalid in (-1,3,11,True,'5',1.5):
            assert http.put(settings,headers=admin_h,json={'repeat_minutes':invalid,'expected_version':0}).status_code==422
        assert http.put(settings,headers=admin_h,json={'repeat_minutes':5,'expected_version':0,'tenant_id':b.id}).status_code==422
        saved=http.put(settings,headers=admin_h,json={'repeat_minutes':5,'expected_version':0})
        assert saved.status_code==200,saved.text
        assert saved.json()=={'repeat_minutes':5,'version':1}
        assert http.get(policy,headers=staff_h).json()=={'repeat_minutes':5}
        assert http.get(policy,headers=other_h).json()=={'repeat_minutes':1}
        assert http.put(settings,headers=sa_h,json={'repeat_minutes':2,'expected_version':0}).status_code==409
        # Disable repeats without changing recovery.
        saved=http.put(settings,headers=sa_h,json={'repeat_minutes':0,'expected_version':1})
        assert saved.status_code==200,saved.text
        assert saved.json()=={'repeat_minutes':0,'version':2}
        assert http.get(policy,headers=staff_h).json()=={'repeat_minutes':0}
        assert http.get(settings,headers=other_h).json()=={'repeat_minutes':1,'version':0}
        assert http.put(settings,headers=sa_h,json={'repeat_minutes':0,'expected_version':2}).json()==saved.json()
        db.expire_all()
        rows=db.query(models.AuditEvent).filter_by(action='recovery_notification_settings_changed').order_by(models.AuditEvent.created_at).all()
        assert [r.changes for r in rows]==[{'previous_repeat_minutes':1,'repeat_minutes':5},{'previous_repeat_minutes':5,'repeat_minutes':0}]
        assert [r.actor_member_id for r in rows]==[member_id,sa.id]
        # Revocation takes effect server-side even in a previously open tab.
        result=grant(member_id,result.json()['version'],[],sa_h)
        assert result.status_code==200,result.text
        assert http.get(settings,headers=admin_h).status_code==403
        assert http.put(settings,headers=admin_h,json={'repeat_minutes':10,'expected_version':2}).status_code==403
        assert http.get(policy,headers=admin_h).json()=={'repeat_minutes':0}
        assert db.query(models.TaskInstance).count()==0
