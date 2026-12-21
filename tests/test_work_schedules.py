import unittest,sys
from pathlib import Path
from datetime import date,datetime
from zoneinfo import ZoneInfo
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"backend"))
import work_schedules as ws

TODAY=date(2026,12,21)
DAYS=[{"start":540,"end":1080,"breaks":[[735,795]]}]*5+[None,None]
class ScheduleTests(unittest.TestCase):
    def setUp(self):
        self.cfg=ws.empty()
        ws.mutate_catalogue(self.cfg,"calendar",{"name":"SL"},TODAY)
        self.cal=next(iter(self.cfg["calendars"]))
        self.payload={"name":"Office","from":TODAY.isoformat(),"timezone":"Asia/Colombo","days":DAYS,"calendar_id":self.cal}
        ws.mutate_catalogue(self.cfg,"schedule",self.payload,TODAY)
        self.sid=next(iter(self.cfg["schedules"]))
        self.member=SimpleNamespace(id="self",timezone_name="Asia/Colombo")
        ws.assign(self.cfg,self.member,{"from":TODAY.isoformat(),"schedule_id":self.sid},TODAY)
    def test_holiday_reminder_working_days_and_consecutive_holidays(self):
        # Friday 25 Dec and Monday 28 Dec are two successive scheduled days off.
        rows=[{"date":"2026-12-25","name":"First","duration":"full"},
              {"date":"2026-12-28","name":"Second","duration":"full"},
              {"date":"2026-12-26","name":"Weekend only","duration":"full"}]
        ws.mutate_catalogue(self.cfg,"holidays",{"id":self.cal,"entries":rows},TODAY)
        get=lambda day:ws.upcoming_holiday_announcements(self.cfg,self.member.id,date.fromisoformat(day))
        self.assertEqual(get("2026-12-23"),[])
        result=get("2026-12-24")
        self.assertEqual([r["name"] for r in result],["First","Second"])
        self.assertEqual([r["working_days_until"] for r in result],[1,1])
        self.assertEqual([r["name"] for r in get("2026-12-25")],["First","Second"])
        self.assertEqual([r["name"] for r in get("2026-12-27")],["Second"])
        self.assertEqual(get("2026-12-29"),[])
        ws.mutate_catalogue(self.cfg,"holidays",{"id":self.cal,"entries":[{"date":"2026-12-25","delete":True}]},TODAY)
        self.assertEqual(get("2026-12-24"),[])
        self.assertEqual([r["name"] for r in get("2026-12-25")],["Second"])
        ws.mutate_catalogue(self.cfg,"holiday_reminder",{"enabled":True,"working_days":3},TODAY)
        self.assertEqual([r["name"] for r in get("2026-12-23")],["Second"])
        ws.mutate_catalogue(self.cfg,"holiday_reminder",{"enabled":False,"working_days":3},TODAY)
        self.assertEqual(get("2026-12-25"),[])

    def test_holiday_reminder_employee_specific_sources_and_revisions(self):
        rows=[{"date":"2026-12-28","name":"Calamari Monday","duration":"full"},
              {"date":"2026-12-29","name":"Calamari Tuesday","duration":"full"}]
        get=lambda member,day:ws.upcoming_holiday_announcements(self.cfg,member,date.fromisoformat(day),rows)
        self.assertEqual(get(self.member.id,"2026-12-25"),[])
        self.assertEqual([r["name"] for r in get("unassigned","2026-12-25")],["Calamari Monday","Calamari Tuesday"])
        # Future schedule change must use the new holiday source on its effective date.
        ws.mutate_catalogue(self.cfg,"schedule",dict(self.payload,id=self.sid,calendar_id=None,**{"from":"2026-12-28"}),TODAY)
        self.assertEqual([r["name"] for r in get(self.member.id,"2026-12-25")],["Calamari Monday","Calamari Tuesday"])
        # Half holidays count as working days for subsequent reminders.
        rows[0]["duration"]="am"
        self.assertEqual([r["name"] for r in get(self.member.id,"2026-12-25")],["Calamari Monday"])
        self.assertEqual([r["name"] for r in get(self.member.id,"2026-12-28")],["Calamari Monday","Calamari Tuesday"])
        for policy in [{"enabled":True,"working_days":0},{"enabled":"yes","working_days":1},{"enabled":True,"working_days":True}]:
            with self.assertRaises(ValueError):
                ws.mutate_catalogue(self.cfg,"holiday_reminder",policy,TODAY)

    def test_delete_manual_calendar_preserves_references(self):
        ws.mutate_catalogue(self.cfg,"calendar",{"name":"Unused"},TODAY)
        unused=next(k for k,c in self.cfg["calendars"].items() if c["name"]=="Unused")
        ws.mutate_catalogue(self.cfg,"holidays",{"id":unused,"entries":[{"date":"2027-01-01","name":"Holiday","duration":"full"}]},TODAY)
        self.assertFalse(ws.calendar_is_referenced(self.cfg,unused))
        ws.mutate_catalogue(self.cfg,"delete_calendar",{"id":unused},TODAY)
        self.assertNotIn(unused,self.cfg["calendars"])
        self.assertTrue(ws.calendar_is_referenced(self.cfg,self.cal))
        with self.assertRaises(ValueError):
            ws.mutate_catalogue(self.cfg,"delete_calendar",{"id":self.cal},TODAY)
        # Changing the schedule to the Calamari source cannot erase its historical calendar.
        ws.mutate_catalogue(self.cfg,"schedule",dict(self.payload,id=self.sid,calendar_id=None,**{"from":"2026-12-22"}),TODAY)
        with self.assertRaises(ValueError):
            ws.mutate_catalogue(self.cfg,"delete_calendar",{"id":self.cal},date(2026,12,23))
        self.cfg["schedules"][self.sid]["archived"]=True
        with self.assertRaises(ValueError):
            ws.mutate_catalogue(self.cfg,"delete_calendar",{"id":self.cal},date(2026,12,23))
        self.assertIn(self.cal,self.cfg["calendars"])
        with self.assertRaises(ValueError):
            ws.mutate_catalogue(self.cfg,"delete_calendar",{"id":"foreign"},TODAY)

    def test_bulk_assignment_all_or_nothing(self):
        second=SimpleNamespace(id="second",timezone_name="Asia/Colombo")
        mismatched=SimpleNamespace(id="wrong",timezone_name="Africa/Johannesburg")
        payload={"from":"2026-12-22","schedule_id":self.sid}
        before=__import__("copy").deepcopy(self.cfg)
        with self.assertRaises(ValueError):
            ws.assign_many(self.cfg,[(second,TODAY),(mismatched,TODAY)],payload)
        self.assertEqual(self.cfg,before)
        ws.assign_many(self.cfg,[(self.member,TODAY),(second,TODAY)],payload)
        self.assertEqual(ws.schedule_for(self.cfg,second.id,date(2026,12,22))["timezone"],"Asia/Colombo")
        self.assertEqual(ws.schedule_for(self.cfg,self.member.id,date(2026,12,22))["timezone"],"Asia/Colombo")
        # Scheduled future changes are preserved, not overwritten wholesale.
        ws.assign(self.cfg,second,{"from":"2027-01-01","schedule_id":None},TODAY)
        ws.assign_many(self.cfg,[(second,TODAY)],{"from":"2026-12-23","schedule_id":self.sid})
        self.assertIsNone(ws.schedule_for(self.cfg,second.id,date(2027,1,1)))
        ws.assign_many(self.cfg,[(self.member,TODAY),(second,TODAY)],{"from":"2026-12-24","schedule_id":None})
        self.assertIsNone(ws.schedule_for(self.cfg,second.id,date(2026,12,24)))
        self.assertIsNotNone(ws.schedule_for(self.cfg,self.member.id,TODAY))

    def test_calamari_holiday_response(self):
        start, end = date(2027,1,1), date(2027,12,31)
        rows = [
            {"name":"New Year", "start":"2026-12-31", "end":"2027-01-02", "halfDay":False},
            {"name":"Half day","start":"2027-05-03","end":"2027-05-03","halfDay":True,"halfdayPeriod":"PM"},
        ]
        result=ws.calamari_holiday_entries(rows+rows,start,end)
        self.assertEqual(result, [
            {"date":"2027-01-01","name":"New Year","duration":"full"},
            {"date":"2027-01-02","name":"New Year","duration":"full"},
            {"date":"2027-05-03","name":"Half day","duration":"pm"},
        ])
        self.assertEqual(ws.calamari_holiday_entries([],start,end),[])
        for invalid in (None,{},[{}],[dict(rows[1],halfdayPeriod="unknown")],[dict(rows[1],halfDay="false")]):
            with self.assertRaises(ValueError):
                ws.calamari_holiday_entries(invalid,start,end)

    def test_revisions_preserve_daily_hours(self):
        ws.mutate_catalogue(self.cfg,"schedule",dict(self.payload,id=self.sid,days=[{"start":540,"end":780,"breaks":[]}]*7,**{"from":"2026-12-22"}), TODAY)
        self.assertEqual(ws.total(ws.daily(self.cfg,"self",TODAY)[1]),480)
        self.assertEqual(ws.total(ws.daily(self.cfg,"self",date(2026,12,22))[1]),240)
        self.assertIsNone(ws.daily(self.cfg,"other",TODAY))
        self.assertIsNone(ws.daily(self.cfg,"self",date(2026,12,20)))
    def test_multiple_breaks_and_half_day(self):
        days=ws.validate_days([{"start":540,"end":1080,"breaks":[[600,630],[735,795]]}]*7)
        windows=ws.work_windows({"days":days},TODAY)
        self.assertEqual(ws.total(windows),450)
        self.assertEqual(ws.total(ws.holiday_windows(windows,{"duration":"am"})),225)
        self.assertEqual(ws.total(ws.holiday_windows(windows,{"duration":"pm"})),225)
    def test_duplicate_import_and_validation(self):
        row={"date":TODAY.isoformat(),"name":"Holiday","duration":"full"}
        ws.mutate_catalogue(self.cfg,"holidays",{"id":self.cal,"entries":[row]},TODAY)
        with self.assertRaises(ValueError):
            ws.mutate_catalogue(self.cfg,"holidays",{"id":self.cal,"entries":[row],"import":True},TODAY)
        with self.assertRaises(ValueError):
            ws.validate_days([{"start":540,"end":1080,"breaks":[[600,660],[630,690]]}]*7)
        with self.assertRaises(ValueError):
            ws.mutate_catalogue(self.cfg,"holidays",{"id":self.cal,"entries":[dict(row,date="2026-12-20")]},TODAY)
    def test_break_reminder(self):
        # 06:45 UTC is 12:15 in Colombo, exact break.
        self.assertTrue(ws.is_break_event(self.cfg,"self",datetime(2026,12,21,6,45),datetime(2026,12,21,7,45),ZoneInfo("Asia/Colombo")))
        self.assertFalse(ws.is_break_event(self.cfg,"self",datetime(2026,12,21,6,30),datetime(2026,12,21,7,45),ZoneInfo("Asia/Colombo")))
    def test_timezone_and_unassign(self):
        with self.assertRaises(ValueError):
            ws.assign(self.cfg,SimpleNamespace(id="other",timezone_name="UTC"),{"from":TODAY.isoformat(),"schedule_id":self.sid},TODAY)
        ws.assign(self.cfg,self.member,{"from":"2026-12-22","schedule_id":None},TODAY)
        self.assertIsNone(ws.daily(self.cfg,"self",date(2026,12,22)))
        self.assertIsNotNone(ws.daily(self.cfg,"self",TODAY))
    def test_paid_breaks_and_legacy_breaks(self):
        row={"start":540,"end":1080,"breaks":[[600,615],[735,795]],"paid_breaks":[[600,615]]}
        days=ws.validate_days([row]*5+[None,None])
        schedule={"days":days}
        self.assertEqual(ws.break_minutes(schedule,TODAY),(15,60))
        self.assertEqual(ws.total(ws.work_windows(schedule,TODAY)),465)
        self.assertEqual(ws.total(ws.work_windows(schedule,TODAY))+ws.break_minutes(schedule,TODAY)[0],480)
        self.assertEqual(ws.break_minutes({"days":DAYS},TODAY),(0,60))
        for paid in ([[601,615]],[[600,615],[600,615]],None):
            with self.assertRaises(ValueError):
                ws.validate_days([dict(row,paid_breaks=paid)]*7)
        ws.mutate_catalogue(self.cfg,"schedule",dict(self.payload,id=self.sid,days=days),TODAY)
        self.assertTrue(ws.is_break_event(self.cfg,"self",datetime(2026,12,21,4,30),datetime(2026,12,21,4,45),ZoneInfo("Asia/Colombo")))

    def test_schedule_delete_unused_historical_and_active_future(self):
        self.assertEqual(ws.schedule_usage(self.cfg,self.sid,TODAY),"in_use")
        with self.assertRaises(ValueError):
            ws.mutate_catalogue(self.cfg,"delete_schedule",{"id":self.sid},TODAY)
        ws.mutate_catalogue(self.cfg,"schedule",dict(self.payload,name="Unused"),TODAY)
        other=next(k for k in self.cfg["schedules"] if k!=self.sid)
        self.assertEqual(ws.schedule_usage(self.cfg,other,TODAY),"unused")
        ws.mutate_catalogue(self.cfg,"delete_schedule",{"id":other},TODAY)
        self.assertNotIn(other,self.cfg["schedules"])
        tomorrow=date(2026,12,22)
        ws.assign(self.cfg,self.member,{"from":tomorrow.isoformat(),"schedule_id":None},TODAY)
        self.assertEqual(ws.schedule_usage(self.cfg,self.sid,tomorrow),"historical")
        ws.assign(self.cfg,self.member,{"from":"2026-12-23","schedule_id":self.sid},TODAY)
        self.assertEqual(ws.schedule_usage(self.cfg,self.sid,tomorrow),"in_use")
        with self.assertRaises(ValueError):
            ws.mutate_catalogue(self.cfg,"delete_schedule",{"id":self.sid},tomorrow)
        ws.assign(self.cfg,self.member,{"from":"2026-12-23","schedule_id":None},tomorrow)
        ws.mutate_catalogue(self.cfg,"delete_schedule",{"id":self.sid},tomorrow)
        self.assertTrue(self.cfg["schedules"][self.sid]["archived"])
        self.assertIsNotNone(ws.schedule_for(self.cfg,"self",TODAY))
        self.assertIsNone(ws.schedule_for(self.cfg,"self",tomorrow))
        with self.assertRaises(ValueError):
            ws.assign(self.cfg,self.member,{"from":"2026-12-24","schedule_id":self.sid},tomorrow)
        with self.assertRaises(ValueError):
            ws.mutate_catalogue(self.cfg,"schedule",dict(self.payload,id=self.sid,**{"from":tomorrow.isoformat()}),tomorrow)

    def test_deleted_employee_does_not_block_archive(self):
        self.assertEqual(ws.schedule_usage(self.cfg,self.sid,TODAY,set()),"historical")
        ws.mutate_catalogue(self.cfg,"delete_schedule",{"id":self.sid},TODAY,set())
        self.assertTrue(self.cfg["schedules"][self.sid]["archived"])

if __name__=="__main__":unittest.main()
