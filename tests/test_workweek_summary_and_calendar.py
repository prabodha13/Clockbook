from datetime import date
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
import main
from test_unsubmitted_task_client_correction import setup_correction, make_task


WEEK = date(2025, 12, 15)


def test_summary_includes_old_submissions_local_dates_and_scopes(setup_correction):
    db, staff, admin, superadmin, client, *_ = setup_correction
    staff.timezone_name = "Asia/Colombo"
    db.commit()
    recorded = [{'start': '2025-12-14T20:00:00Z', 'end': '2025-12-14T21:30:00Z'}]
    original = make_task(db, staff, client, status='submitted', execution_date=WEEK,
                         estimated_minutes=120, segments=recorded, submitted_pod_id=staff.pod_id)
    make_task(db, staff, client, status='todo', execution_date=WEEK, estimated_minutes=30, segments=[])
    make_task(db, staff, client, status='submitted', execution_date=date(2025, 12, 16),
              estimated_minutes=60, segments=recorded, submitted_pod_id=None)
    make_task(db, admin, client, status='submitted', execution_date=WEEK, estimated_minutes=90, segments=recorded)
    own = main.workweek_summary(staff.id, WEEK, staff, db)
    assert len(own['days']) == 7
    assert own['days']['2025-12-15'] == {'recorded_seconds': 10800.0, 'estimated_minutes': 150}
    assert own['days']['2025-12-16']['estimated_minutes'] == 60
    scoped = main.workweek_summary(staff.id, WEEK, admin, db)
    assert scoped['days']['2025-12-15'] == {'recorded_seconds': 5400.0, 'estimated_minutes': 150}
    assert scoped['days']['2025-12-16']['estimated_minutes'] == 0
    assert original.segments == recorded and original.status == 'submitted'
    with pytest.raises(HTTPException) as exc:
        main.workweek_summary(admin.id, WEEK, staff, db)
    assert exc.value.status_code == 403
    with pytest.raises(HTTPException) as exc:
        main.workweek_summary(staff.id, date(2025, 12, 16), staff, db)
    assert exc.value.status_code == 400


def test_busy_blocks_local_wall_time_all_day_and_exclusions():
    actor = SimpleNamespace(timezone_name='Asia/Colombo', email='employee@example.com')
    timed = dict(id='meet', summary='Meeting', start={'dateTime':'2025-12-15T04:30:00Z'},
                 end={'dateTime':'2025-12-15T06:00:00Z'})
    all_day = dict(id='leave', start={'date':'2025-12-16'}, end={'date':'2025-12-18'})
    overnight = dict(id='night', start={'dateTime':'2025-12-18T17:30:00Z'},
                    end={'dateTime':'2025-12-18T19:30:00Z'})
    ignored = [dict(timed, id='free', transparency='transparent'),
               dict(timed, id='cancel', status='cancelled'),
               dict(timed, id='decline', attendees=[{'self':True,'responseStatus':'declined'}]),
               dict(timed, id='decline_email', attendees=[{'email':'EMPLOYEE@example.com','responseStatus':'declined'}]),
               dict(timed, id='location', eventType='workingLocation')]
    days = main._planner_busy_events_by_day([timed, all_day, overnight, *ignored], actor, WEEK)
    assert days['2025-12-15'] == [{'id':'meet','title':'Meeting','start_minute':600,'end_minute':690,'all_day':False}]
    assert days['2025-12-16'][0]['all_day'] and days['2025-12-17'][0]['all_day']
    assert days['2025-12-18'][0]['start_minute'] == 1380
    assert days['2025-12-18'][0]['end_minute'] == 1440
    assert days['2025-12-19'][0]['start_minute'] == 0
    assert days['2025-12-19'][0]['end_minute'] == 60


def test_calendar_uses_only_own_token_and_complete_pagination(monkeypatch):
    actor = SimpleNamespace(timezone_name='Asia/Colombo', email='me@example.com', google_refresh_token='connected')
    token_calls, requests = [], []
    monkeypatch.setattr(main, 'get_google_access_token', lambda member, db: token_calls.append(member) or 'test-token')
    def response(url, **kwargs):
        requests.append((url, dict(kwargs['params']), kwargs['headers']))
        page = {'nextPageToken':'page2'} if len(requests)==1 else {
            'items':[dict(id='event', start={'date':'2025-12-15'}, end={'date':'2025-12-16'})]}
        return SimpleNamespace(raise_for_status=lambda: None, json=lambda: page)
    monkeypatch.setattr(main.httpx, 'get', response)
    result = main.workweek_calendar(WEEK, actor, None)
    assert token_calls == [actor]
    assert requests[0][0].endswith('/primary/events')
    assert requests[0][1]['timeMin'] == '2025-12-14T18:30:00+00:00'
    assert requests[1][1]['pageToken'] == 'page2'
    assert requests[0][2]['Authorization'] == 'Bearer test-token'
    assert result['connected'] and result['days']['2025-12-15'][0]['all_day']
    actor.google_refresh_token = None
    assert main.workweek_calendar(WEEK, actor, None) == {'connected':False,'days':{}}
    assert len(token_calls) == 1


def test_calendar_failure_is_not_free_time(monkeypatch):
    actor = SimpleNamespace(timezone_name='UTC', email='me@example.com', google_refresh_token='connected')
    monkeypatch.setattr(main, 'get_google_access_token', lambda *_: 'token')
    def fail(*args, **kwargs):
        raise OSError('upstream')
    monkeypatch.setattr(main.httpx, 'get', fail)
    result = main.workweek_calendar(WEEK, actor, None)
    assert result['connected'] and result['error'] and not result['days']


def test_revoked_calendar_is_disconnected(monkeypatch):
    actor = SimpleNamespace(timezone_name='UTC', email='me@example.com', google_refresh_token='connected')
    def revoke(member, _):
        member.google_refresh_token = None
        return None
    monkeypatch.setattr(main, 'get_google_access_token', revoke)
    assert main.workweek_calendar(WEEK, actor, None) == {'connected':False,'days':{}}
