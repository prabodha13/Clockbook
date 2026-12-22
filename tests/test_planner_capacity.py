"""Planner availability arithmetic and the actual endpoint with isolated data."""
import ast
import sys
import unittest
from pathlib import Path
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace as NS
from unittest.mock import MagicMock, Mock
from zoneinfo import ZoneInfo

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'backend'))
import planner_capacity as cap
import work_schedules as ws
import activity_trends as trends

class Error(Exception):
    def __init__(self,status,detail=''):
        self.status_code=status

class FixedDateTime(datetime):
    @classmethod
    def now(cls,tz=None):
        value=cls(2026,12,21,11,0,tzinfo=timezone.utc)
        return value.astimezone(tz) if tz is not None else value.replace(tzinfo=None)

WEEK=date(2026,12,21)

class CalculationTests(unittest.TestCase):
    def test_after_meetings_lunch_and_plans(self):
        row=cap.day_capacity(cap.OFFICE,[(600,660),(630,690),(735,795),(1050,1140)],0,90)
        self.assertEqual(row['busy_minutes'],120)
        self.assertEqual(row['available_minutes'],270)
        # Overlapping meetings union; lunch and outside-hours are not deducted.
        self.assertEqual(row['calendar_free_windows'],[[540,600],[690,735],[795,1050]])

    def test_today_only_future_busy(self):
        row=cap.day_capacity(cap.OFFICE,[(540,660),(840,900)],660,90)
        self.assertEqual(row['elapsed_minutes'],120)
        self.assertEqual(row['busy_minutes'],180)
        self.assertEqual(row['remaining_busy_minutes'],60)
        self.assertEqual(row['available_minutes'],210)

    def test_reconciles_workload_without_elapsed_not_recorded(self):
        row=cap.day_capacity(cap.OFFICE,[],991,0,recorded_seconds=315*60)
        self.assertEqual(row['available_minutes'],165)
        self.assertEqual(row['schedulable_minutes'],89)
        self.assertEqual(row['recorded_minutes']+row['available_minutes'],480)

    def test_recorded_meeting_is_not_double_counted(self):
        row=cap.day_capacity(cap.OFFICE,[(540,660),(630,690)],690,30,
                             recorded_seconds=120*60,recorded_ranges=[(540,660)])
        self.assertEqual(row['busy_minutes'],150)
        self.assertEqual(row['untracked_busy_minutes'],30)
        self.assertEqual(row['available_minutes'],300)

    def test_completed_meeting_tail_releases_only_unused_booking(self):
        # The Planner submits reconciled busy intervals; the existing server
        # arithmetic must deduct the actual work only once.
        base=dict(recorded_seconds=20*60, recorded_ranges=[(600,620)])
        booked=cap.day_capacity(cap.OFFICE,[(600,660)],620,0,**base)
        completed=cap.day_capacity(cap.OFFICE,[(600,620)],620,0,**base)
        self.assertEqual(completed["available_minutes"]-booked["available_minutes"],40)
        self.assertEqual(completed["available_minutes"],460)
        self.assertEqual(completed["remaining_busy_minutes"],0)
        overlap=cap.day_capacity(cap.OFFICE,[(600,620),(640,680)],620,0,**base)
        self.assertEqual(overlap["untracked_busy_minutes"],40)
        self.assertEqual(overlap["available_minutes"],420)

    def test_expired_reservation_retains_other_recorded_time(self):
        # Meeting ended untracked, but an independent ad hoc timer was recorded
        # during 20 minutes. Another appointment also overlaps the old booking.
        base=dict(recorded_seconds=20*60,recorded_ranges=[(600,620)])
        booked=cap.day_capacity(cap.OFFICE,[(600,660),(640,680)],680,0,**base)
        released=cap.day_capacity(cap.OFFICE,[(640,680)],680,0,**base)
        self.assertEqual(released["recorded_minutes"],20)
        self.assertEqual(released["untracked_busy_minutes"],40)
        self.assertEqual(released["available_minutes"],420)
        self.assertEqual(released["available_minutes"]-booked["available_minutes"],20)
        self.assertEqual(cap.day_capacity(cap.OFFICE,[],680,0)["available_minutes"],480)

    def test_cancelled_meeting_releases_capacity(self):
        self.assertEqual(cap.day_capacity(cap.OFFICE,[],0,60)['available_minutes']-
                         cap.day_capacity(cap.OFFICE,[(840,900)],0,60)['available_minutes'],60)

    def test_holiday_all_day_overplanning_and_unestimated(self):
        self.assertEqual(cap.day_capacity([],[],0,30)['overplanned_minutes'],30)
        self.assertEqual(cap.day_capacity(cap.OFFICE,[(0,1440)],0,0)['available_minutes'],0)
        self.assertEqual(cap.day_capacity(cap.OFFICE,[],0,0,2)['unestimated_tasks'],2)

    def test_partial_leave_windows(self):
        self.assertEqual(cap.day_capacity([(840,1080)],[(540,660),(900,960)],0,60)['available_minutes'],120)

class EndpointTests(unittest.TestCase):
    def setUp(self):
        path=ROOT/'backend/main.py'
        tree=ast.parse(path.read_text())
        nodes=[fn for fn in tree.body if isinstance(fn,ast.FunctionDef) and fn.name in ('workweek_planning_capacity','_planner_busy_events_by_day')]
        for fn in nodes:
            fn.decorator_list=[]
            for arg in fn.args.args: arg.annotation=None
            if fn.name != "_planner_busy_events_by_day": fn.args.defaults=[]
        self.db=MagicMock()
        self.member=NS(tenant_id='tenant',id='self',google_refresh_token='connected',weekly_capacity_hours=40,role='member',pod_id=None,timezone_name='UTC',email='self@example.org')
        self.leave=Mock(return_value=({}, {}, 'ready'))
        self.config=ws.empty()
        self.env=dict(work_schedules=ws,_work_schedule_config=lambda *_:(None,self.config),date=date,datetime=FixedDateTime,timedelta=timedelta,timezone=timezone,HTTPException=Error,models=NS(TaskInstance=MagicMock()),planner_capacity=cap,trends=trends,_member_zone=lambda _:ZoneInfo('UTC'),_planner_capacity_leave=self.leave,parse_utc_naive=lambda v:datetime.fromisoformat(v.replace('Z','+00:00')).replace(tzinfo=None),_local_workday_utc_bounds=lambda d,m:(datetime.combine(d,datetime.min.time()),datetime.combine(d+timedelta(days=1),datetime.min.time())))
        column=self.env['models'].TaskInstance.execution_date
        column.__ge__.return_value='week_start'
        column.__le__.return_value='week_end'
        self.env['models'].TaskInstance.tenant_id.__eq__.return_value='tenant_scope'
        self.env['models'].TaskInstance.owner_id.__eq__.return_value='owner_scope'
        exec(compile(ast.Module(body=nodes,type_ignores=[]),str(path),'exec'),self.env)
        self.get=self.env['workweek_planning_capacity']
        self.rows=self.db.query.return_value.filter.return_value.yield_per
        self.rows.return_value=[]
        self.payload={'week_start':WEEK.isoformat(),'busy':{(WEEK+timedelta(days=i)).isoformat():[] for i in range(7)}}
    def test_uses_only_outstanding_estimates_and_remaining_time(self):
        self.rows.return_value=[(WEEK,120,[{'start':'2026-12-21T09:00:00Z','end':'2026-12-21T10:00:00Z'}],'paused'),
                                (WEEK, None, [], 'todo')]
        self.payload['busy'][WEEK.isoformat()]=[[540,600],[840,900]]
        day=self.get(self.payload,self.member,self.db)['days'][WEEK.isoformat()]
        self.assertEqual(day['remaining_planned_minutes'],60)
        self.assertEqual(day['available_minutes'],300)
        self.assertEqual(day['recorded_minutes'],60)
        self.assertEqual(day['untracked_busy_minutes'],60)
        self.assertEqual(day['schedulable_minutes'],240)
        self.assertEqual(day['unestimated_tasks'],1)
        self.leave.assert_called_once_with(self.db,self.member,WEEK,WEEK+timedelta(days=6),None)
    def test_submitted_and_unplanned_recorded_time_counts(self):
        self.rows.return_value=[
            (None,None,[{'start':'2026-12-21T09:00:00Z','end':'2026-12-21T10:00:00Z'}],'submitted'),
            (WEEK,90,[{'start':'2026-12-21T10:00:00Z','end':'2026-12-21T10:30:00Z'}],'submitted'),
            (WEEK,30,[],'todo'),
        ]
        day=self.get(self.payload,self.member,self.db)['days'][WEEK.isoformat()]
        self.assertEqual(day['recorded_minutes'],90)
        self.assertEqual(day['remaining_planned_minutes'],30)
        self.assertEqual(day['available_minutes'],360)

    def test_short_leave_deducted_from_quota_even_if_timing_missing(self):
        key='2026-12-22'
        self.leave.return_value=({key:7200},{key:[None]},'ready')
        day=self.get(self.payload,self.member,self.db)['days'][key]
        self.assertEqual(day['work_minutes'],360)
        self.assertEqual(day['available_minutes'],360)
        self.assertIsNone(day['calendar_free_windows'])

    def test_cancellation_and_decline_feed(self):
        event=dict(id='meeting',start={'dateTime':'2026-12-22T14:00:00Z'},end={'dateTime':'2026-12-22T15:00:00Z'})
        normal=self.env['_planner_busy_events_by_day']([event],self.member,WEEK)
        cancelled=self.env['_planner_busy_events_by_day']([dict(event,status='cancelled'),dict(event,id='declined',attendees=[{'self':True,'responseStatus':'declined'}])],self.member,WEEK)
        key='2026-12-22'
        self.payload['busy'][key]=[[r['start_minute'],r['end_minute']] for r in normal[key]]
        self.assertEqual(self.get(self.payload,self.member,self.db)['days'][key]['available_minutes'],420)
        self.assertEqual(cancelled[key],[])
        self.payload['busy'][key]=[]
        self.assertEqual(self.get(self.payload,self.member,self.db)['days'][key]['available_minutes'],480)
    def test_only_identifiable_video_meetings_receive_expiry_metadata(self):
        event=dict(id="meeting", start={"dateTime":"2026-12-22T10:00:00Z"},
                   end={"dateTime":"2026-12-22T11:00:00Z"}, hangoutLink="https://meet.google.com/example")
        conference=dict(event,id="conference",hangoutLink=None,conferenceData={"entryPoints":[{"entryPointType":"video","uri":"https://meet.google.com/example"}]})
        ordinary=dict(event,id="ordinary",hangoutLink=None)
        focus=dict(event,id="focus",eventType="focusTime")
        overnight=dict(event,id="overnight",end={"dateTime":"2026-12-23T01:00:00Z"})
        lunch=dict(event,id="lunch",start={"dateTime":"2026-12-22T12:15:00Z"},end={"dateTime":"2026-12-22T13:15:00Z"})
        # A real assigned schedule: the calendar mapper honours the configured break,
        # not the title or a hard-coded time.
        ws.mutate_catalogue(self.config,"schedule",{"name":"Office","from":WEEK.isoformat(),
            "timezone":"UTC","days":[{"start":540,"end":1080,"breaks":[[735,795]]}]*5+[None,None]},WEEK)
        schedule_id=next(iter(self.config["schedules"]))
        ws.assign(self.config,self.member,{"from":WEEK.isoformat(),"schedule_id":schedule_id},WEEK)
        data=self.env["_planner_busy_events_by_day"]([event,conference,ordinary,focus,overnight,lunch],self.member,WEEK,self.config)
        by_id={row["id"]:row for row in data["2026-12-22"]}
        for ident in ("meeting","conference"):
            self.assertEqual(by_id[ident]["meeting_ends_at"],"2026-12-22T11:00:00Z")
        for ident in ("ordinary","focus","overnight","lunch"):
            self.assertNotIn("meeting_ends_at",by_id[ident])
        self.assertNotIn("meeting_ends_at",data["2026-12-23"][0])

    def test_unknown_leave_no_invented_capacity(self):
        key='2026-12-22'
        self.leave.return_value=({key:14400},{key:[None]},'ready')
        day=self.get(self.payload,self.member,self.db)['days'][key]
        self.assertEqual(day['status'],'estimate')
        self.assertEqual(day['uncertainty'],'leave_unverified')
        self.assertEqual(day['work_minutes'],240)
        self.assertEqual(day['available_minutes'],240)
        self.assertIsNone(day['schedulable_minutes'])
        self.leave.return_value=({}, {}, 'error')
        self.assertEqual(self.get(self.payload,self.member,self.db)['days'][key],{'status':'leave_unavailable'})
    def test_verified_partial_leave_excludes_overlapping_meetings(self):
        key='2026-12-22'
        # Four-hour morning leave; remaining four hours anchored to office end.
        self.leave.return_value=({key:14400},{key:[(datetime(2026,12,22,9),datetime(2026,12,22,13))]},'ready')
        self.payload['busy'][key]=[[600,660],[900,960]]
        day=self.get(self.payload,self.member,self.db)['days'][key]
        self.assertEqual(day['status'],'ready')
        self.assertEqual(day['work_minutes'],240)
        self.assertEqual(day['busy_minutes'],60)
        self.assertEqual(day['available_minutes'],180)

    def test_full_day_leave_weekend_and_unverified_schedule(self):
        key='2026-12-22'
        self.leave.return_value=({key:28800},{},'ready')
        days=self.get(self.payload,self.member,self.db)['days']
        self.assertEqual(days[key]['available_minutes'],0)
        self.assertEqual(days['2026-12-26']['available_minutes'],0)
        self.member.weekly_capacity_hours=20
        self.leave.return_value=({}, {}, 'ready')
        day=self.get(self.payload,self.member,self.db)['days'][key]
        self.assertEqual(day['uncertainty'],'schedule_unverified')
        self.assertEqual(day['available_minutes'],240)
        self.assertIsNone(day['schedulable_minutes'])
    def configure(self, days, holiday=None):
        ws.mutate_catalogue(self.config, "calendar", {"name":"Office"}, WEEK)
        calendar_id=next(iter(self.config["calendars"]))
        if holiday:
            ws.mutate_catalogue(self.config,"holidays",{"id":calendar_id,"entries":[holiday]},WEEK)
        ws.mutate_catalogue(self.config,"schedule",{"name":"Standard","timezone":"UTC","from":WEEK.isoformat(),"days":days,"calendar_id":calendar_id},WEEK)
        ws.assign(self.config,self.member,{"from":WEEK.isoformat(),"schedule_id":next(iter(self.config["schedules"]))},WEEK)

    def test_configured_lunch_part_time_and_weekend(self):
        hours={"start":540,"end":1080,"breaks":[[735,795]]}
        self.configure([hours,{"start":540,"end":780,"breaks":[]},None,None,None,hours,None])
        self.payload["busy"][WEEK.isoformat()]=[[735,795],[900,960]]
        result=self.get(self.payload,self.member,self.db)["days"]
        self.assertEqual(result[WEEK.isoformat()]["available_minutes"],420)
        self.assertEqual(result[WEEK.isoformat()]["busy_minutes"],60)
        self.assertEqual(result["2026-12-22"]["available_minutes"],240)
        self.assertEqual(result["2026-12-26"]["scheduled_minutes"],480)
        self.assertEqual(result["2026-12-23"]["available_minutes"],0)

    def test_paid_breaks_do_not_consume_planner_capacity_twice(self):
        hours={"start":540,"end":1080,"breaks":[[600,615],[735,795]],"paid_breaks":[[600,615]]}
        self.configure([hours]*5+[None,None])
        self.payload["busy"][WEEK.isoformat()]=[[600,615],[735,795],[900,960]]
        result=self.get(self.payload,self.member,self.db)["days"][WEEK.isoformat()]
        self.assertEqual(result["scheduled_minutes"],465)
        self.assertEqual(result["paid_scheduled_minutes"],480)
        self.assertEqual(result["paid_break_minutes"],15)
        self.assertEqual(result["unpaid_break_minutes"],60)
        self.assertEqual(result["busy_minutes"],60)
        self.assertEqual(result["available_minutes"],405)

    def test_holiday_and_approved_leave_overlap(self):
        day="2026-12-22"
        self.configure([{"start":540,"end":1080,"breaks":[[720,780]]}]*5+[None]*2,
                       {"date":day,"name":"Holiday","duration":"am"})
        self.leave.return_value=({day:14400},{day:[(datetime(2026,12,22,9),datetime(2026,12,22,14))]},"ready")
        row=self.get(self.payload,self.member,self.db)["days"][day]
        self.assertEqual(row["holiday_minutes"],240)
        self.assertEqual(row["leave_minutes"],0)
        self.assertEqual(row["available_minutes"],240)

    def test_full_holiday_without_google_or_calamari(self):
        day="2026-12-22"
        self.configure([{"start":540,"end":1080,"breaks":[[735,795]]}]*5+[None]*2,
                       {"date":day,"name":"Holiday","duration":"full"})
        self.leave.return_value=({},{}, "disconnected")
        self.member.google_refresh_token=None
        self.payload["calendar_verified"]=False
        data=self.get(self.payload,self.member,self.db)["days"]
        self.assertEqual(data[day]["available_minutes"],0)
        self.assertEqual(data[day]["status"],"ready")
        self.assertEqual(data[day]["holiday_name"],"Holiday")
        self.assertTrue(data[WEEK.isoformat()]["calendar_unverified"])
        self.assertIsNone(data[WEEK.isoformat()]["schedulable_minutes"])

    def test_invalid_snapshot_disconnected_and_scope(self):
        # No owner ID is accepted or used; the query selects authenticated member.
        self.payload['owner_id']='another'
        self.get(self.payload,self.member,self.db)
        args=self.db.query.return_value.filter.call_args.args
        self.assertEqual(len(args),2)
        self.assertEqual(args,("tenant_scope","owner_scope"))
        self.env["models"].TaskInstance.owner_id.__eq__.assert_called_with("self")
        self.env["models"].TaskInstance.tenant_id.__eq__.assert_called_with("tenant")
        self.payload['busy'][WEEK.isoformat()]=[[0,1441]]
        with self.assertRaises(Error) as cm: self.get(self.payload,self.member,self.db)
        self.assertEqual(cm.exception.status_code,422)
        self.payload['busy'][WEEK.isoformat()]=[]
        self.member.google_refresh_token=None
        with self.assertRaises(Error) as cm: self.get(self.payload,self.member,self.db)
        self.assertEqual(cm.exception.status_code,409)

if __name__=='__main__': unittest.main()
