from datetime import datetime, timedelta
from types import SimpleNamespace

import database
import main
import models
from test_additional_admin_permissions import _tenant, _member


def test_meeting_reminder_returns_end_time_without_changing_eligibility(monkeypatch):
    with database.SessionLocal() as db:
        tenant=_tenant(db,'meeting-reminder-metadata')
        member=_member(db,tenant.id,'meeting-reminder-metadata@example.com')
        member.google_refresh_token='test-only'
        db.commit()
        now=datetime.utcnow()
        start=now-timedelta(minutes=2)
        end=now+timedelta(minutes=30)
        stamp=lambda value:value.isoformat()+'Z'
        events=[
            {'id':'expired','summary':'Expired','hangoutLink':'https://meet.example/expired',
             'start':{'dateTime':stamp(now-timedelta(minutes=60))},'end':{'dateTime':stamp(now-timedelta(minutes=1))}},
            {'id':'not-video','summary':'Non-video','start':{'dateTime':stamp(start)},'end':{'dateTime':stamp(end)}},
            {'id':'active','summary':'Current meeting','hangoutLink':'https://meet.example/active',
             'start':{'dateTime':stamp(start)},'end':{'dateTime':stamp(end)}},
        ]
        monkeypatch.setattr(main,'get_google_access_token',lambda *_:'test-token')
        monkeypatch.setattr(main.httpx,'get',lambda *args,**kwargs:SimpleNamespace(
            raise_for_status=lambda:None,json=lambda:{'items':events}))
        result=main.get_meeting_now(member,db)
        assert result=={'connected':True,'meeting':{'id':'active','summary':'Current meeting',
                       'starts_at':stamp(start),'ends_at':stamp(end),'meet_url':'https://meet.example/active'}}
        assert db.query(models.TaskInstance).filter(models.TaskInstance.owner_id==member.id).count()==0
        client=models.Client(name='Meeting client')
        db.add(client);db.flush()
        db.add(models.TaskInstance(client_id=client.id,client_name=client.name,name='Current meeting',
                                   owner_id=member.id,source_calendar_event_id='active',status='todo',segments=[]))
        db.commit()
        # Existing duplicate suppression remains in effect.
        assert main.get_meeting_now(member,db)=={'connected':True,'meeting':None}


def test_meeting_reminder_returns_video_entry_point(monkeypatch):
    with database.SessionLocal() as db:
        tenant=_tenant(db,'meeting-link-entry-point')
        member=_member(db,tenant.id,'meeting-link-entry-point@example.com')
        member.google_refresh_token='test-only'
        db.commit()
        now=datetime.utcnow()
        stamp=lambda value:value.isoformat()+'Z'
        event={'id':'entry-point','summary':'Video meeting',
               'conferenceData':{'entryPoints':[{'entryPointType':'phone','uri':'tel:+123'},
                   {'entryPointType':'video','uri':'https://meet.google.com/abc-defg-hij'}]},
               'start':{'dateTime':stamp(now+timedelta(minutes=1))},
               'end':{'dateTime':stamp(now+timedelta(minutes=30))}}
        monkeypatch.setattr(main,'get_google_access_token',lambda *_:'test-token')
        monkeypatch.setattr(main.httpx,'get',lambda *args,**kwargs:SimpleNamespace(
            raise_for_status=lambda:None,json=lambda:{'items':[event]}))
        assert main.get_meeting_now(member,db)['meeting']['meet_url']=='https://meet.google.com/abc-defg-hij'
