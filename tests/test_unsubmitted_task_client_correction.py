from datetime import datetime
from copy import deepcopy
import pytest
from fastapi import HTTPException
import database, main, models, schemas
from test_additional_admin_permissions import _tenant, _member


@pytest.fixture
def setup_correction(request):
    s = database.SessionLocal()
    try:
        suffix = request.node.name
        tenant = _tenant(s, 'client_correction_tenant_' + suffix)
        foreign = _tenant(s, 'client_correction_foreign_' + suffix)
        other = _member(s, foreign.id, 'correction-foreign-' + suffix + '@example.com')
        foreign_client = models.Client(name='Foreign client')
        s.add(foreign_client); s.commit()
        foreign_task = models.TaskInstance(client_id=foreign_client.id, client_name=foreign_client.name, name='Ordinary', owner_id=other.id)
        s.add(foreign_task); s.commit()
        foreign_ids = (foreign_client.id, foreign_task.id)
        s.info['tenant_id'] = tenant.id
        p1 = models.Pod(name='Correction pod 1'); p2 = models.Pod(name='Correction pod 2')
        s.add_all([p1,p2]); s.commit()
        staff = _member(s, tenant.id, 'correction-staff-' + suffix + '@example.com', pod_id=p1.id)
        admin = _member(s, tenant.id, 'correction-admin-' + suffix + '@example.com', 'admin', p1.id)
        superadmin = _member(s, tenant.id, 'correction-super-' + suffix + '@example.com', 'super_admin')
        s.info['tenant_id'] = tenant.id
        old = models.Client(name='Old client', pod_id=p1.id)
        new = models.Client(name='New client', pod_id=p1.id)
        other_pod = models.Client(name='Other pod client', pod_id=p2.id)
        shared = models.Client(name='Shared client')
        internal = models.Client(name='Internal Support')
        s.add_all([old,new,other_pod,shared,internal]); s.commit()
        yield s, staff, admin, superadmin, old, new, other_pod, shared, internal, foreign_ids
    finally:
        s.rollback(); s.close()


def make_task(s, staff, old, **kw):
    fields = dict(owner_id=staff.id, client_id=old.id, client_name=old.name,
                  name='Accounts preparation', role='', task_type='Billable: Accounts',
                  status='paused', segments=[{'start':'2026-12-07T09:00:00','end':'2026-12-07T09:30:00'}],
                  period_type='year', period_year=2026, period_types=['year'])
    fields.update(kw)
    task = models.TaskInstance(**fields); s.add(task); s.commit(); return task


def request_change(s, staff, task, new, **kw):
    return main.correct_unsubmitted_task_client(task.id, schemas.TaskClientChange(client_id=new.id, expected_client_id=kw.get('expected_client_id',task.client_id)), staff, s)


def test_correct_task_client_preserves_all_other_columns_and_audit(setup_correction):
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    s.info['actor_member_id'] = staff.id
    for status in ('todo','paused','running'):
        task = make_task(s, staff, old, status=status, segments=([{ 'start':'2026-12-07T09:00:00','end':None}] if status=='running' else [] if status=='todo' else [{'start':'2026-12-07T09:00:00','end':'2026-12-07T09:30:00'}]), last_heartbeat_at=datetime(2026,12,7,9,15) if status=='running' else None)
        before = {c.name: deepcopy(getattr(task,c.name)) for c in models.TaskInstance.__table__.columns if c.name not in ('client_id','client_name')}
        assert any(t.id == task.id and t.can_change_client for t in main.list_tasks(staff,s))
        changed = request_change(s,staff,task,new)
        assert changed.client_id==new.id and changed.client_name==new.name
        assert before == {k:getattr(changed,k) for k in before}
        audit = s.query(models.AuditEvent).filter_by(entity_id=task.id,action='unsubmitted_task_client_corrected').one()
        assert audit.actor_member_id==staff.id and audit.changes['old']['client_id']==old.id and audit.changes['new']['client_id']==new.id
        with pytest.raises(HTTPException) as err: request_change(s,staff,task,shared,expected_client_id=old.id)
        assert err.value.status_code == 409
        if status=='running':
            task.status='paused'; s.commit()


def test_exclusions_and_scope(setup_correction):
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    task=make_task(s,staff,old)
    for actor in (admin,sa):
        with pytest.raises(HTTPException) as err: request_change(s,actor,task,new)
        assert err.value.status_code==403
    for target in (other_pod,internal):
        with pytest.raises(HTTPException) as err: request_change(s,staff,task,target)
        assert err.value.status_code==403
    with pytest.raises(HTTPException) as err:
        main.correct_unsubmitted_task_client(task.id,schemas.TaskClientChange(client_id=foreign[0],expected_client_id=old.id),staff,s)
    assert err.value.status_code==404
    with pytest.raises(HTTPException) as err:
        main.correct_unsubmitted_task_client(foreign[1],schemas.TaskClientChange(client_id=new.id,expected_client_id=old.id),staff,s)
    assert err.value.status_code==404
    assert request_change(s,staff,task,shared).client_id==shared.id
    excluded = [dict(status='submitted',submitted_at=datetime.utcnow()),dict(tracks_number_label='Bills'),dict(name='Bank reconciliation'),dict(name='Dext processing'),dict(source_calendar_event_id='event'),dict(quick_meeting_request_id='meeting'),dict(task_type='Learning & Development'),dict(task_type='Helping/Training'),dict(task_type='Non-billable: Internal Admin'),dict(pushed_to_karbon=True),dict(start_count=5),dict(client_id=internal.id,client_name=internal.name)]
    for fields in excluded:
        t=make_task(s,staff,old,**fields)
        with pytest.raises(HTTPException) as err: request_change(s,staff,t,new)
        assert err.value.status_code==400, fields
        listed=next((x for x in main.list_tasks(staff,s) if x.id==t.id),None)
        assert listed is None or (listed.can_change_client == (fields.get('task_type') == 'Non-billable: Internal Admin'))
    mapped=make_task(s,staff,old)
    s.add(models.KarbonPilotTaskMapping(member_id=staff.id,work_key='work',slot='slot',task_id=mapped.id,client_id=old.id)); s.commit()
    assert not next(t for t in main.list_tasks(staff,s) if t.id==mapped.id).can_change_client
    with pytest.raises(HTTPException) as err: request_change(s,staff,mapped,new)
    assert err.value.status_code==400
    secret=make_task(s,sa,old)
    assert secret.id not in {t.id for t in main.list_tasks(admin,s)}


def test_http_owner_and_tenant_guards(setup_correction):
    from fastapi.testclient import TestClient
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    task = make_task(s, staff, old)
    for actor, token in ((staff, 'client-correction-staff-token'), (admin, 'client-correction-admin-token')):
        s.add(models.Session(token=token, user_id=actor.user_id, member_id=actor.id)); s.commit()
    http = TestClient(main.app)
    url = f'/api/tasks/{task.id}/client'
    payload = {'client_id':new.id, 'expected_client_id':old.id}
    staff_headers = {'Authorization':'Bearer client-correction-staff-token'}
    admin_headers = {'Authorization':'Bearer client-correction-admin-token'}
    assert http.patch(url,json=payload).status_code == 401
    assert http.patch(url,json=payload,headers=admin_headers).status_code == 403
    assert http.patch(url,json={**payload,'owner_id':admin.id},headers=staff_headers).status_code == 422
    assert http.patch(url,json={**payload,'client_id':foreign[0]},headers=staff_headers).status_code == 404
    assert http.patch(url,json={**payload,'client_id':other_pod.id},headers=staff_headers).status_code == 403
    assert http.patch(f'/api/tasks/{foreign[1]}/client',json=payload,headers=staff_headers).status_code == 404
    listed=http.get('/api/tasks',headers=staff_headers)
    assert listed.status_code == 200 and next(t for t in listed.json() if t['id']==task.id)['can_change_client'] is True
    result=http.patch(url,json=payload,headers=staff_headers)
    assert result.status_code == 200 and result.json()['client_id']==new.id
    assert http.patch(url,json=payload,headers=staff_headers).status_code == 409


def test_edit_ordinary_task(setup_correction):
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    s.add_all([models.TaskTypeOption(name='Non-billable: Internal Admin', is_billable=False), models.TaskTypeOption(name='Billable: General', is_billable=True), models.Role(name='Bookkeeper')]); s.commit()
    task=make_task(s,staff,old,task_type='Non-billable: Internal Admin',period_type=None,period_year=None,period_types=[])
    expected=dict(client_id=old.id,name=task.name,role='',task_type=task.task_type)
    values=dict(client_id=new.id,name='Corrected',role='Bookkeeper',task_type='Billable: General')
    payload=schemas.TaskEdit(expected=expected,values=values)
    before={c.name:deepcopy(getattr(task,c.name)) for c in models.TaskInstance.__table__.columns if c.name not in ('client_id','client_name','name','role','task_type')}
    assert next(t for t in main.list_tasks(staff,s) if t.id==task.id).can_change_client
    result=main.edit_unsubmitted_task(task.id,payload,staff,s)
    assert result.name=='Corrected' and result.task_type=='Billable: General' and result.client_id==new.id
    assert before=={k:getattr(result,k) for k in before}
    assert s.query(models.AuditEvent).filter_by(entity_id=task.id,action='unsubmitted_task_edited').count()==1
    with pytest.raises(HTTPException) as err: main.edit_unsubmitted_task(task.id,payload,staff,s)
    assert err.value.status_code==409


def test_edit_rejects_invalid_changes(setup_correction):
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    admin_client=models.Client(name='Internal Admin (2026)'); s.add(admin_client)
    s.add_all([models.TaskTypeOption(name='Billable: General', is_billable=True), models.TaskTypeOption(name='Billable: Annual',is_billable=True,period_types=['year'],period_required=True)]); s.commit()
    task=make_task(s,staff,old,task_type='Billable: General',period_type=None,period_year=None,period_types=[])
    expected=dict(client_id=old.id,name=task.name,role='',task_type=task.task_type)
    for changes,code in [({'client_id':other_pod.id},403),({'client_id':internal.id},403),({'client_id':admin_client.id},400),({'task_type':'Billable: Annual'},400),({'name':'Dext processing'},400),({'role':'Unknown role'},400)]:
        with pytest.raises(HTTPException) as err:
            main.edit_unsubmitted_task(task.id,schemas.TaskEdit(expected=expected,values={**expected,**changes}),staff,s)
        assert err.value.status_code==code
    assert task.client_id==old.id and task.name==expected['name']
    task.status='submitted'; s.commit()
    with pytest.raises(HTTPException) as err:
        main.edit_unsubmitted_task(task.id,schemas.TaskEdit(expected=expected,values={**expected,'name':'New name'}),staff,s)
    assert err.value.status_code==400
