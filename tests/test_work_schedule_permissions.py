"""DB-backed authorization and Calamari integration checks (run in CI)."""
from datetime import datetime, timedelta
import pytest
from fastapi import HTTPException
import database, main, models
from test_additional_admin_permissions import _tenant, _member


def test_work_schedule_tenant_pod_demo_scope():
    with database.SessionLocal() as db:
        tenant=_tenant(db,"work-schedule-scope")
        p1,p2=models.Pod(name="A"),models.Pod(name="B")
        db.add_all([p1,p2]);db.commit()
        owner=_member(db,tenant.id,"ws-owner@example.com","super_admin",p1.id)
        other_owner=_member(db,tenant.id,"ws-other-owner@example.com","super_admin",p2.id)
        admin=_member(db,tenant.id,"ws-admin@example.com","admin",p1.id)
        staff=_member(db,tenant.id,"ws-staff@example.com","member",p1.id)
        outsider=_member(db,tenant.id,"ws-outside@example.com","member",p2.id)
        foreign_tenant=_tenant(db,"work-schedule-foreign")
        foreign=_member(db,foreign_tenant.id,"ws-foreign@example.com")
        db.info["tenant_id"]=tenant.id
        db.info["actor_member_id"]=owner.id
        with pytest.raises(HTTPException) as error:
            main.get_work_schedules(current_member=admin,db=db)
        assert error.value.status_code==403
        admin.additional_permissions=[main.PERMISSION_MANAGE_WORK_SCHEDULES]
        db.commit()
        initial=main.get_work_schedules(current_member=owner,db=db)
        today=initial["today"]
        state=main.save_work_schedules({"action":"calendar","name":"Office","version":initial["version"]},current_member=owner,db=db)
        cal=next(iter(state["calendars"]))
        days=[{"start":540,"end":1080,"breaks":[[735,795]]}]*5+[None,None]
        state=main.save_work_schedules({"action":"schedule","name":"Standard","timezone":str(main._member_zone(staff)),"from":today,"days":days,"calendar_id":cal,"version":state["version"]},current_member=owner,db=db)
        sid=next(iter(state["schedules"]))
        scoped=main.get_work_schedules(current_member=admin,db=db)
        assert {m["id"] for m in scoped["members"]}=={admin.id,staff.id}
        assert not scoped["can_edit_catalogue"]
        demo=main.get_work_schedules(current_member=owner,db=db,demo_admin=True)
        assert {m["id"] for m in demo["members"]}=={owner.id,admin.id,staff.id}
        assert other_owner.id not in {m["id"] for m in demo["members"]}
        for target in (outsider,foreign,other_owner):
            with pytest.raises(HTTPException) as error:
                main.save_work_schedules({"action":"assign","member_id":target.id,"schedule_id":sid,"from":today,"version":state["version"]},current_member=admin,db=db)
            assert error.value.status_code==403
        with pytest.raises(HTTPException) as error:
            main.save_work_schedules({"action":"calendar","name":"Denied","version":state["version"]},current_member=admin,db=db)
        assert error.value.status_code==403
        with pytest.raises(HTTPException) as error:
            main.save_work_schedules({"action":"delete_schedule","id":sid,"version":state["version"]},current_member=admin,db=db)
        assert error.value.status_code==403
        # Deleting a shared calendar requires catalogue permissions, even if unused.
        with pytest.raises(HTTPException) as error:
            main.save_work_schedules({"action":"delete_calendar","id":cal,"version":state["version"]},current_member=admin,db=db)
        assert error.value.status_code==403
        assert state["calendar_usage"][cal] is True
        with pytest.raises(HTTPException) as error:
            main.save_work_schedules({"action":"delete_calendar","id":cal,"version":state["version"]},current_member=owner,db=db)
        assert error.value.status_code==422
        changed=main.save_work_schedules({"action":"assign","member_id":staff.id,"schedule_id":sid,"from":today,"version":state["version"]},current_member=admin,db=db)
        assert next(m for m in changed["members"] if m["id"]==staff.id)["assignments"][0]["schedule_id"]==sid
        with pytest.raises(HTTPException) as error:
            main.save_work_schedules({"action":"assign","member_id":staff.id,"schedule_id":None,"from":today,"version":state["version"]},current_member=admin,db=db)
        assert error.value.status_code==409
        with pytest.raises(HTTPException):
            main.get_work_schedules(current_member=staff,db=db)
        # Shared catalogue deletion is allowed only for workspace-wide managers.
        owner_state=main.get_work_schedules(current_member=owner,db=db)
        assert owner_state["schedule_usage"][sid]=="in_use"
        with pytest.raises(HTTPException) as error:
            main.save_work_schedules({"action":"delete_schedule","id":sid,"version":owner_state["version"]},current_member=owner,db=db)
        assert error.value.status_code==422
        admin.pod_id=None
        db.commit()
        admin_state=main.get_work_schedules(current_member=admin,db=db)
        assert admin_state["can_edit_catalogue"]
        new=main.save_work_schedules({"action":"schedule","name":"Unused","timezone":str(main._member_zone(staff)),"from":today,"days":days,"calendar_id":cal,"version":admin_state["version"]},current_member=admin,db=db)
        unused=next(k for k,schedule in new["schedules"].items() if schedule["name"]=="Unused")
        assert new["schedule_usage"][unused]=="unused"
        deleted=main.save_work_schedules({"action":"delete_schedule","id":unused,"version":new["version"]},current_member=admin,db=db)
        assert unused not in deleted["schedules"] and sid in deleted["schedules"]
        with_cal=main.save_work_schedules({"action":"calendar","name":"Unused calendar","version":deleted["version"]},current_member=admin,db=db)
        free_cal=next(k for k,c in with_cal["calendars"].items() if c["name"]=="Unused calendar")
        assert with_cal["calendar_usage"][free_cal] is False
        without_cal=main.save_work_schedules({"action":"delete_calendar","id":free_cal,"version":with_cal["version"]},current_member=admin,db=db)
        assert free_cal not in without_cal["calendars"] and cal in without_cal["calendars"]



def test_manual_holiday_calendar_does_not_add_calamari_holidays(monkeypatch):
    import work_schedules as ws
    from types import SimpleNamespace
    from datetime import date
    day=date(2027,1,4)
    config=ws.empty()
    ws.mutate_catalogue(config,"calendar",{"name":"Office"},day)
    cal=next(iter(config["calendars"]))
    days=[{"start":540,"end":780,"breaks":[]}]*7
    ws.mutate_catalogue(config,"schedule",{"name":"Part time","timezone":"UTC","from":day.isoformat(),"days":days,"calendar_id":cal},day)
    member=SimpleNamespace(id="self",email="self@example.com",timezone_name="UTC",weekly_capacity_hours=40,capacity_effective_from=None)
    ws.assign(config,member,{"schedule_id":next(iter(config["schedules"])),"from":day.isoformat()},day)
    calls=[]
    monkeypatch.setattr(main,"_calamari_credentials",lambda db:("tenant","fake"))
    def post(tenant,key,path,payload):
        calls.append(path)
        return [{"employeeEmail":member.email,"status":"APPROVED","absenceCategory":"TIMEOFF","from":day.isoformat(),"to":day.isoformat(),"entitlementAmountUnit":"DAYS","entitlementAmount":0.5}]
    monkeypatch.setattr(main,"_calamari_post",post)
    result,meta=main._calamari_daily_adjustments(None,[member],day,day,schedule_config=config)
    assert result[member.id][day.isoformat()]==7200
    assert calls==["leave/request/v1/find-advanced"]

def test_calamari_holiday_view_scope_and_cache(monkeypatch):
    with database.SessionLocal() as db:
        tenant=_tenant(db,"ws-holiday-view")
        p1,p2=models.Pod(name="A"),models.Pod(name="B")
        db.add_all([p1,p2]);db.commit()
        admin=_member(db,tenant.id,"holiday-admin@example.com","admin",p1.id)
        staff=_member(db,tenant.id,"holiday-staff@example.com","member",p1.id)
        outsider=_member(db,tenant.id,"holiday-other@example.com","member",p2.id)
        hidden=_member(db,tenant.id,"holiday-hidden@example.com","super_admin",p1.id)
        foreign_tenant=_tenant(db,"ws-holiday-foreign")
        foreign=_member(db,foreign_tenant.id,"holiday-foreign@example.com")
        db.info["tenant_id"]=tenant.id
        db.info["actor_member_id"]=admin.id
        admin.additional_permissions=[main.PERMISSION_MANAGE_WORK_SCHEDULES]
        db.commit()
        calls=[]
        monkeypatch.setattr(main,"_calamari_credentials",lambda db:("workspace","fake"))
        def post(tenant,key,path,payload):
            calls.append((path,payload))
            return [{"name":"Holiday", "start":"2027-01-01","end":"2027-01-01","halfDay":False}]
        monkeypatch.setattr(main,"_calamari_post",post)
        for target in (outsider,hidden,foreign):
            with pytest.raises(HTTPException) as error:
                main.get_work_schedule_calamari_holidays(target.id,2027,current_member=admin,db=db)
            assert error.value.status_code==403
        with pytest.raises(HTTPException) as error:
            main.get_work_schedule_calamari_holidays(staff.id,2027,current_member=staff,db=db)
        assert error.value.status_code==403
        assert calls==[]
        result=main.get_work_schedule_calamari_holidays(staff.id,2027,current_member=admin,db=db)
        assert result["entries"]==[{"name":"Holiday","date":"2027-01-01","duration":"full"}]
        assert calls==[("holiday/v1/find",{"employee":staff.email,"from":"2027-01-01","to":"2027-12-31"})]
        assert main.get_work_schedule_calamari_holidays(staff.id,2027,current_member=admin,db=db,refresh=True)==result
        assert len(calls)==1
        monkeypatch.setattr(main,"_calamari_credentials",lambda db:None)
        with pytest.raises(HTTPException) as error:
            main.get_work_schedule_calamari_holidays(staff.id,2027,current_member=admin,db=db)
        assert error.value.status_code==503

def test_bulk_schedule_scope_and_atomic_validation():
    with database.SessionLocal() as db:
        tenant=_tenant(db,"work-schedule-bulk")
        p1,p2=models.Pod(name="A"),models.Pod(name="B")
        db.add_all([p1,p2]);db.commit()
        owner=_member(db,tenant.id,"bulk-owner@example.com","super_admin",p1.id)
        admin=_member(db,tenant.id,"bulk-admin@example.com","admin",p1.id)
        first=_member(db,tenant.id,"bulk-first@example.com","member",p1.id)
        second=_member(db,tenant.id,"bulk-second@example.com","member",p1.id)
        outside=_member(db,tenant.id,"bulk-outside@example.com","member",p2.id)
        hidden=_member(db,tenant.id,"bulk-hidden@example.com","super_admin",p1.id)
        foreign_tenant=_tenant(db,"work-schedule-bulk-foreign")
        foreign=_member(db,foreign_tenant.id,"bulk-foreign@example.com")
        db.info["tenant_id"]=tenant.id
        db.info["actor_member_id"]=owner.id
        admin.additional_permissions=[main.PERMISSION_MANAGE_WORK_SCHEDULES]
        first.timezone_name="Asia/Colombo"
        second.timezone_name="Africa/Johannesburg"
        db.commit()
        start=main.get_work_schedules(current_member=owner,db=db)
        state=main.save_work_schedules({"action":"schedule","name":"Bulk test","timezone":"Asia/Colombo","from":start["today"],"days":[{"start":540,"end":1080,"breaks":[]}]*5+[None,None],"version":start["version"]},current_member=owner,db=db)
        sid=next(iter(state["schedules"]))
        payload={"action":"assign_many","version":state["version"],"member_ids":[first.id,second.id],"schedule_id":sid,"from":(datetime.now()+timedelta(days=2)).date().isoformat()}
        for target in (outside,hidden,foreign):
            with pytest.raises(HTTPException) as error:
                main.save_work_schedules(dict(payload,member_ids=[first.id,target.id]),current_member=admin,db=db)
            assert error.value.status_code==403
        with pytest.raises(HTTPException) as error:
            main.save_work_schedules(dict(payload,member_ids=[first.id,first.id]),current_member=admin,db=db)
        assert error.value.status_code==422
        with pytest.raises(HTTPException) as error:
            main.save_work_schedules(payload,current_member=admin,db=db)
        assert error.value.status_code==422
        unchanged=main.get_work_schedules(current_member=admin,db=db)
        assert unchanged["version"]==state["version"]
        assert not next(m for m in unchanged["members"] if m["id"]==first.id)["assignments"]
        second.timezone_name="Asia/Colombo"
        db.commit()
        changed=main.save_work_schedules(payload,current_member=admin,db=db)
        assert all(next(m for m in changed["members"] if m["id"]==i)["assignments"][-1]["schedule_id"]==sid for i in (first.id,second.id))
        with pytest.raises(HTTPException) as error:
            main.save_work_schedules(payload,current_member=admin,db=db)
        assert error.value.status_code==409


def test_personal_holiday_announcement_scope_and_reminder_permission(monkeypatch):
    from datetime import date, timezone
    with database.SessionLocal() as db:
        tenant=_tenant(db,"ws-holiday-announcement")
        pod=models.Pod(name="A")
        db.add(pod);db.commit()
        owner=_member(db,tenant.id,"announcement-owner@example.com","super_admin")
        admin=_member(db,tenant.id,"announcement-admin@example.com","admin",pod.id)
        employee=_member(db,tenant.id,"announcement-employee@example.com","member",pod.id)
        other=_member(db,tenant.id,"announcement-other@example.com","member")
        db.info["tenant_id"]=tenant.id
        db.info["actor_member_id"]=owner.id
        admin.additional_permissions=[main.PERMISSION_MANAGE_WORK_SCHEDULES]
        db.commit()
        now=datetime.now(main._member_zone(employee)).date()
        initial=main.get_work_schedules(current_member=owner,db=db)
        assert initial["holiday_reminder"]=={"enabled":True,"working_days":1}
        state=main.save_work_schedules({"action":"calendar","name":"Personal schedule calendar","version":initial["version"]},current_member=owner,db=db)
        cal=next(iter(state["calendars"]))
        state=main.save_work_schedules({"action":"holidays","id":cal,"entries":[{"date":max(now,date.fromisoformat(state["today"])).isoformat(),"name":"Personal holiday","duration":"full"}],"version":state["version"]},current_member=owner,db=db)
        day=max(now,date.fromisoformat(state["today"])).isoformat()
        state=main.save_work_schedules({"action":"schedule","name":"All week","timezone":str(main._member_zone(employee)),"from":now.isoformat(),"calendar_id":cal,"days":[{"start":540,"end":1020,"breaks":[]}]*7,"version":state["version"]},current_member=owner,db=db)
        sid=next(iter(state["schedules"]))
        state=main.save_work_schedules({"action":"assign","member_id":employee.id,"schedule_id":sid,"from":now.isoformat(),"version":state["version"]},current_member=owner,db=db)
        monkeypatch.setattr(main,"_calamari_credentials",lambda db:None)
        actual=main.get_my_holiday_announcements(current_member=employee,db=db)
        assert [h["name"] for h in actual["holidays"]]==["Personal holiday"]
        assert main.get_my_holiday_announcements(current_member=other,db=db)["holidays"]==[]
        policy={"action":"holiday_reminder","enabled":False,"working_days":1,"version":state["version"]}
        for actor in (employee,admin):
            with pytest.raises(HTTPException) as error:
                main.save_work_schedules(policy,current_member=actor,db=db)
            assert error.value.status_code==403
        main.save_work_schedules(policy,current_member=owner,db=db)
        assert main.get_my_holiday_announcements(current_member=employee,db=db)["holidays"]==[]
