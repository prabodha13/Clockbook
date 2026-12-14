"""Lifecycle regression tests using the existing real SQLite / mocked Karbon fixture."""
import json
from datetime import datetime
from types import SimpleNamespace

import database
import karbon_planning
import main
import models
from test_karbon_planner_combined import kp


STATUS = '/api/integrations/karbon/work-status'
RETURN = '/api/integrations/karbon/planner-return'
CLOSE = '/api/integrations/karbon/task-close/'
RETRY = '/api/integrations/karbon/work-close-retry'


def enable(kp, status=True, close=True):
    with database.SessionLocal() as db:
        db.info['tenant_id'] = kp.tenant
        row = db.query(models.TenantSetting).filter_by(key=main.KARBON_PLANNER_POLICY_KEY).one()
        row.value = json.dumps({**json.loads(row.value), 'allow_status_changes': status, 'allow_submit_close': close})
        db.commit()


def patch_mock(kp, monkeypatch, code=200):
    calls = []
    def patch(self, url, json):
        calls.append((url, json))
        if code in (200, 204):
            kp.row['PrimaryStatus'] = json['PrimaryStatus']
            kp.row['SecondaryStatus'] = None
        return SimpleNamespace(status_code=code, json=lambda: kp.row.copy())
    monkeypatch.setattr(karbon_planning.httpx.Client, 'patch', patch, raising=False)
    return calls


def change(kp, status='Completed', expected='Ready To Start', confirm=True):
    return kp.api.post(STATUS, headers=kp.headers, json={'work_key': kp.work, 'status': status, 'expected_status': expected, 'confirm_clear_secondary': confirm})


def close(kp, task_id):
    return kp.api.post(CLOSE+task_id, headers=kp.headers, json={'confirm_clear_secondary': True})


def submit(kp, task_id):
    payload={'note':'Completed work'}
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        t=db.get(models.TaskInstance,task_id)
        if t.period_types:
            payload.update(period_type='monthly',period_year=2026,period_number=11)
    r=kp.api.post(f'/api/tasks/{task_id}/submit',headers=kp.headers,json=payload)
    assert r.status_code==200,r.text
    return r.json()


def test_write_disabled_by_default(kp, monkeypatch):
    calls=patch_mock(kp,monkeypatch)
    assert kp.preview().json()['allow_status_changes'] is False
    assert change(kp).status_code==403
    assert not calls


def test_direct_status_change_audited_and_cache_invalidated(kp, monkeypatch):
    enable(kp);calls=patch_mock(kp,monkeypatch)
    kp.row['SecondaryStatus']='Client review'
    assert kp.preview().json()['allow_status_changes'] is True
    assert kp.preview().json()['cached'] is True
    r=change(kp,'In Progress');assert r.status_code==200,r.text
    assert r.json()=={'status':'In Progress'}
    assert calls==[('https://api.karbonhq.com/v3/WorkItems/'+kp.work,{'PrimaryStatus':'In Progress'})]
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        audit=db.query(models.AuditEvent).filter_by(action='karbon_status_change').one()
        assert audit.actor_member_id==kp.member and audit.entity_id==kp.work
        assert audit.changes=={'previous':'Ready To Start','new':'In Progress','previous_secondary':'Client review'}
    data=kp.preview().json();assert not data['cached'] and data['items'][0]['status']=='In Progress'


def test_stale_status_and_missing_confirmation_blocked(kp, monkeypatch):
    enable(kp);calls=patch_mock(kp,monkeypatch)
    assert change(kp,confirm=False).status_code==422
    assert change(kp,expected='Waiting').status_code==409
    assert not calls


def test_reassigned_and_foreign_actor_rejected(kp, monkeypatch):
    enable(kp);calls=patch_mock(kp,monkeypatch)
    kp.row['AssigneeEmailAddress']='other@example.com'
    assert change(kp).status_code==403
    r=kp.api.post(STATUS,headers=kp.foreign_headers,json={'work_key':kp.work,'status':'Completed','expected_status':'Ready To Start','confirm_clear_secondary':True})
    assert r.status_code==403 and not calls


def test_direct_completion_without_import_is_idempotent(kp, monkeypatch):
    enable(kp);calls=patch_mock(kp,monkeypatch)
    assert change(kp).status_code==200
    assert change(kp).status_code==200
    assert len(calls)==1 and kp.counts()==(0,0,0)
    assert not kp.preview().json()['items']


def test_submit_close_only_after_time_saved_and_independent_permission(kp, monkeypatch):
    enable(kp,status=False,close=True);calls=patch_mock(kp,monkeypatch)
    r=kp.plan();assert r.status_code==201,r.text
    task=r.json()[0]['id']
    assert kp.api.get(CLOSE+task,headers=kp.headers).json()['available']
    assert change(kp).status_code==403
    assert close(kp,task).status_code==409
    saved=submit(kp,task)
    assert close(kp,task).status_code==200
    assert close(kp,task).status_code==200
    assert len(calls)==1
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        t=db.get(models.TaskInstance,task);assert t.status=='submitted' and t.note=='Completed work'
        assert t.submitted_at.isoformat()==saved['submitted_at'].removesuffix('Z')


def test_failed_remote_close_does_not_lose_submitted_time(kp, monkeypatch):
    enable(kp,status=False,close=True);calls=patch_mock(kp,monkeypatch,code=503)
    r=kp.plan();assert r.status_code==201,r.text
    task=r.json()[0]['id'];saved=submit(kp,task)
    assert close(kp,task).status_code==502
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        t=db.get(models.TaskInstance,task);assert t.status=='submitted' and t.note=='Completed work'
        assert t.submitted_at.isoformat()==saved['submitted_at'].removesuffix('Z')
    calls=patch_mock(kp,monkeypatch)
    r=kp.api.post(RETRY,headers=kp.headers,json={'work_key':kp.work,'confirm_clear_secondary':True})
    assert r.status_code==200,r.text
    assert len(calls)==1 and kp.counts()==(1,1,1)


def test_group_cannot_close_until_all_linked_tasks_submitted(kp, monkeypatch):
    enable(kp);calls=patch_mock(kp,monkeypatch)
    r=kp.plan([kp.template_task,kp.template_task2]);assert r.status_code==201,r.text
    t1,t2=[t['id'] for t in r.json()]
    assert not kp.api.get(CLOSE+t1,headers=kp.headers).json()['available']
    submit(kp,t1)
    assert close(kp,t1).status_code==409
    assert change(kp).status_code==409 and not calls
    assert kp.api.get(CLOSE+t2,headers=kp.headers).json()['available']
    submit(kp,t2)
    assert close(kp,t2).status_code==200 and len(calls)==1


def test_return_then_reimport(kp):
    r=kp.plan(day=kp.future);assert r.status_code==201,r.text
    t=r.json()[0]['id']
    ret=kp.api.post(RETURN,headers=kp.headers,json={'work_key':kp.work});assert ret.status_code==200,ret.text
    assert ret.json()['returned_task_ids']==[t] and kp.counts()==(0,0,0)
    assert kp.preview().json()['items'][0]['already_planned'] is False
    assert kp.plan().status_code==201 and kp.counts()==(1,1,1)


def test_return_rejects_reset_or_submitted_work(kp):
    r=kp.plan();assert r.status_code==201,r.text
    task=r.json()[0]['id']
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        db.add(models.ClockStartEvent(tenant_id=kp.tenant,task_id=task,member_id=kp.member));db.commit()
    ret=kp.api.post(RETURN,headers=kp.headers,json={'work_key':kp.work});assert ret.status_code==409,ret.text
    assert kp.counts()==(1,1,1)
    submit(kp,task)
    assert kp.api.post(RETURN,headers=kp.headers,json={'work_key':kp.work}).status_code==409


def test_settings_independent_and_persisted(kp):
    path='/api/integrations/karbon/planner-settings'
    r=kp.api.get(path,headers=kp.headers);assert r.status_code==200,r.text
    cfg=r.json();assert not cfg['allow_status_changes'] and not cfg['allow_submit_close']
    data={'enabled':True,'member_ids':[kp.member],'version':cfg['version'],'allow_status_changes':True,'allow_submit_close':False}
    r=kp.api.put(path,headers=kp.headers,json=data);assert r.status_code==200,r.text
    assert r.json()['allow_status_changes'] and not r.json()['allow_submit_close']
    assert kp.preview().json()['allow_status_changes'] and not kp.preview().json()['allow_submit_close']


def test_return_group_all_or_nothing_and_preserves_saved_client_mapping(kp):
    r=kp.plan([kp.template_task,kp.template_task2],day=kp.future);assert r.status_code==201,r.text
    ids={t['id'] for t in r.json()}
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        identity=main._karbon_planner_client_identity(kp.row)
        key=main._karbon_planner_link_key(kp.binding,identity)
        db.add(models.TenantSetting(tenant_id=kp.tenant,key=key,value=kp.client));db.commit()
    r=kp.api.post(RETURN,headers=kp.headers,json={'work_key':kp.work});assert r.status_code==200,r.text
    assert set(r.json()['returned_task_ids'])==ids and kp.counts()==(0,0,0)
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        assert db.query(models.TenantSetting).filter_by(key=key).one().value==kp.client


def test_unmatched_admin_can_close_without_planning_but_not_pod_member(kp,monkeypatch):
    enable(kp);calls=patch_mock(kp,monkeypatch)
    kp.row['ClientUserDefinedIdentifier']='UNKNOWN'
    kp.row['ClientName']='Unmatched Client'
    # The workspace administrator may close directly assigned public work; a pod member may not.
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        member=db.get(models.Member,kp.member);member.role='member';db.commit()
    assert change(kp).status_code==403 and not calls
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        member=db.get(models.Member,kp.member);member.role='super_admin';db.commit()
    assert change(kp).status_code==200 and len(calls)==1
