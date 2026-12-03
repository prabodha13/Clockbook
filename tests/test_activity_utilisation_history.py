from datetime import date
import pytest
from fastapi import HTTPException
import main, models, schemas, database
from test_additional_admin_permissions import _tenant, _member
from activity_trends import utilisation_on


def test_delete_history_restores_previous_target_and_is_scoped():
    s=database.SessionLocal()
    try:
        t=_tenant(s,'tenant_util_history'); other=_tenant(s,'tenant_util_history_other')
        sa=_member(s,t.id,'util-target-history-sa@example.com','super_admin')
        admin=_member(s,t.id,'util-target-history-admin@example.com','admin')
        staff=_member(s,t.id,'util-target-history-staff@example.com')
        foreign=_member(s,other.id,'util-target-history-foreign@example.com')
        s.info["tenant_id"]=t.id
        s.info["actor_member_id"]=sa.id
        a,b,c= date(2025,10,1),date(2025,11,1),date(2025,12,1)
        for d,p in [(a,80),(b,87.5),(c,None)]:
            main.update_activity_utilisation(staff.id,schemas.ActivityUtilisationUpdate(effective_from=d,percentage=p),current_member=sa,db=s)
        for actor,member,status in [(admin,staff,403),(staff,staff,403),(sa,foreign,404)]:
            with pytest.raises(HTTPException) as err:
                main.delete_activity_utilisation(member.id,b,current_member=actor,db=s)
            assert err.value.status_code==status
        result=main.delete_activity_utilisation(staff.id,b,current_member=sa,db=s)
        assert result['deleted'] is True
        rows=s.query(models.ActivityUtilisationTarget).filter_by(member_id=staff.id).order_by(models.ActivityUtilisationTarget.effective_from).all()
        assert [(r.effective_from,r.percentage) for r in rows]==[(a,80),(c,None)]
        assert utilisation_on(rows,b)==80
        assert utilisation_on(rows,c) is None
        assert s.query(models.AuditEvent).filter_by(entity_type="ActivityUtilisationTarget",action="delete").count()==1
        main.delete_activity_utilisation(staff.id,a,current_member=sa,db=s)
        assert [(r['effective_from'],r['percentage']) for r in main.activity_utilisation_settings(current_member=sa,db=s) if r['member_id']==staff.id]==[(c,None)]
        with pytest.raises(HTTPException) as err:
            main.delete_activity_utilisation(staff.id,a,current_member=sa,db=s)
        assert err.value.status_code==404
    finally: s.close()
