from types import SimpleNamespace
import json
import database
import models
import main
import karbon_planning
from test_karbon_planner_combined import kp
from test_karbon_work_lifecycle import enable, change, patch_mock, submit, close


def configure(kp, flag=True):
    enable(kp)
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        row=db.query(models.TenantSetting).filter_by(key=main.KARBON_PLANNER_POLICY_KEY).one()
        row.value=json.dumps({**json.loads(row.value),'record_completion_notes':flag})
        db.commit()


def notes_mock(monkeypatch, code=201):
    calls=[]
    def post(self,url,json):
        calls.append((url,json))
        return SimpleNamespace(status_code=code)
    monkeypatch.setattr(karbon_planning.httpx.Client,'post',post,raising=False)
    return calls


def test_note_disabled(kp,monkeypatch):
    enable(kp);patch_mock(kp,monkeypatch);calls=notes_mock(monkeypatch)
    assert change(kp).status_code==200 and not calls


def test_completion_note_verified_author_and_no_repeat(kp,monkeypatch):
    configure(kp);patch_mock(kp,monkeypatch);calls=notes_mock(monkeypatch)
    assert change(kp,'In Progress').status_code==200 and not calls
    r=change(kp,expected='In Progress');assert r.status_code==200,r.text
    assert r.json()['completion_note']=='created'
    assert change(kp).status_code==200 and len(calls)==1
    url,payload=calls[0]
    assert url.endswith('/v3/Notes') and payload['AuthorEmailAddress']==kp.row['AssigneeEmailAddress'].casefold()
    assert payload['Timelines']==[{'EntityType':'WorkItem','EntityKey':kp.work}]
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        a=db.query(models.AuditEvent).filter_by(action='karbon_completion_note').one()
        assert a.actor_member_id==kp.member and a.changes['outcome']=='created'


def test_note_failure_preserves_submission_and_completion(kp,monkeypatch):
    configure(kp);patch_mock(kp,monkeypatch);calls=notes_mock(monkeypatch,503)
    r=kp.plan();assert r.status_code==201,r.text
    task=r.json()[0]['id'];submit(kp,task)
    r=close(kp,task);assert r.status_code==200,r.text
    assert r.json()['completion_note']=='failed_or_unconfirmed'
    assert close(kp,task).status_code==200 and len(calls)==1
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        assert db.get(models.TaskInstance,task).status=='submitted'
        assert db.query(models.AuditEvent).filter_by(action='karbon_status_change').count()==1


def test_setting_defaults_and_persists(kp):
    path='/api/integrations/karbon/planner-settings'
    cfg=kp.api.get(path,headers=kp.headers).json();assert cfg['record_completion_notes'] is False
    r=kp.api.put(path,headers=kp.headers,json={'enabled':True,'member_ids':[kp.member],'version':cfg['version'],'record_completion_notes':True})
    assert r.status_code==200 and r.json()['record_completion_notes'] is True
