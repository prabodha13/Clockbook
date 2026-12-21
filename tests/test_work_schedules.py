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
if __name__=="__main__":unittest.main()
