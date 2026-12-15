from datetime import datetime
from copy import deepcopy
import pytest
from fastapi import HTTPException
import main, models, schemas
from test_unsubmitted_task_client_correction import setup_correction, make_task


def test_split_preserves_time_and_selections(setup_correction):
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    t = make_task(s, staff, old, adjusted_seconds=2100, note='Original notes')
    before = {c.name: deepcopy(getattr(t,c.name)) for c in models.TaskInstance.__table__.columns}
    s.add(models.ClockStartEvent(member_id=staff.id, task_id=t.id)); s.commit()
    copy = main.reassign_task(t.id, schemas.TaskReassign(owner_id=admin.id), admin, s)
    assert copy.id != t.id and copy.owner_id == admin.id and copy.status == 'todo'
    assert copy.segments == [] and copy.adjusted_seconds is None and not copy.note
    assert copy.submitted_at is None and copy.submitted_by_id is None and not copy.pushed_to_karbon
    for field in ('client_id','client_name','name','role','task_type','period_type','period_year','period_types'):
        assert getattr(copy,field) == before[field]
    assert before == {k:getattr(t,k) for k in before}
    assert s.query(models.ClockStartEvent).filter_by(task_id=t.id,member_id=staff.id).count()==1
    assert s.query(models.AuditEvent).filter_by(entity_id=t.id,action='task_reassignment_split').count()==1
    with pytest.raises(HTTPException) as e:
        main.reassign_task(t.id, schemas.TaskReassign(owner_id=admin.id), admin,s)
    assert e.value.status_code==409


def test_empty_transfer_and_protected_tasks(setup_correction):
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    t=make_task(s,staff,old,status='todo',segments=[])
    result=main.reassign_task(t.id,schemas.TaskReassign(owner_id=admin.id),admin,s)
    assert result.id==t.id and result.owner_id==admin.id and result.segments==[]
    for fields in (dict(status='running'),dict(status='submitted'),dict(source_calendar_event_id='event'),dict(tracks_number_label='Bills')):
        t=make_task(s,staff,old,**fields)
        with pytest.raises(HTTPException):
            main.reassign_task(t.id,schemas.TaskReassign(owner_id=admin.id),admin,s)
        assert t.owner_id==staff.id
    t=make_task(s,staff,old)
    with pytest.raises(HTTPException):
        main.reassign_task(t.id,schemas.TaskReassign(owner_id=sa.id),admin,s)
    with pytest.raises(HTTPException):
        main.reassign_task(t.id,schemas.TaskReassign(owner_id=admin.id),staff,s)


def test_utilisation_credit_stays_with_original_owner(setup_correction, monkeypatch):
    from datetime import date
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    class Frozen(datetime):
        @classmethod
        def utcnow(cls): return cls(2026,12,7,12,0)
    monkeypatch.setattr(main,'datetime',Frozen)
    monkeypatch.setattr(main,'_calamari_daily_adjustments',lambda *a,**k: ({},{'connected':True,'warnings':[]}))
    main._personal_leave_cache.clear()
    for m in (staff,admin):
        m.timezone_name='UTC'; m.capacity_effective_from=date(2025,1,1)
        main.set_personal_utilisation_visibility(m.id,schemas.PersonalUtilisationPreferenceUpdate(enabled=True),sa,s)
    t=make_task(s,staff,old,adjusted_seconds=2100)
    before=main.my_utilisation(staff,s)['today']['overall']['actual_seconds']
    recipient_before=main.my_utilisation(admin,s)['today']['overall']['actual_seconds']
    assert before==2100
    main.reassign_task(t.id,schemas.TaskReassign(owner_id=admin.id),admin,s)
    assert main.my_utilisation(staff,s)['today']['overall']['actual_seconds']==before
    assert main.my_utilisation(admin,s)['today']['overall']['actual_seconds']==recipient_before==0


def test_pod_and_tenant_scope(setup_correction):
    from test_additional_admin_permissions import _member
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    outside=_member(s,staff.tenant_id,'outside-reassign@example.com',pod_id=other_pod.pod_id)
    t=make_task(s,staff,old)
    with pytest.raises(HTTPException) as e:
        main.reassign_task(t.id,schemas.TaskReassign(owner_id=outside.id),admin,s)
    assert e.value.status_code==403
    with pytest.raises(HTTPException) as e:
        main.reassign_task(t.id,schemas.TaskReassign(owner_id=outside.id),sa,s)
    assert e.value.status_code==403  # target cannot access pod-assigned client
    with pytest.raises(HTTPException) as e:
        main.reassign_task(foreign[1],schemas.TaskReassign(owner_id=staff.id),sa,s)
    assert e.value.status_code==404


def test_handover_labels_and_independent_resume_reset(setup_correction, monkeypatch):
    # This test covers same-day resume; its shared fixture uses a fixed work date.
    class Frozen(datetime):
        @classmethod
        def utcnow(cls): return cls(2026, 12, 7, 12, 0)
    monkeypatch.setattr(main, 'datetime', Frozen)
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    t = make_task(s, staff, old)
    copy = main.reassign_task(t.id, schemas.TaskReassign(owner_id=admin.id), admin, s)
    assert copy.reassigned_from_name == staff.name and not copy.handed_over
    original = next(row for row in main.list_tasks(staff, s) if row.id == t.id)
    assert original.handed_over and original.assigned_to_name == admin.name
    recipient_before = {c.name: deepcopy(getattr(copy, c.name)) for c in models.TaskInstance.__table__.columns}
    assert main.start_task(t.id, schemas.TaskStart(), staff, s).status == 'running'
    assert main.reset_task(t.id, staff, s).status == 'todo'
    assert t.segments == []
    assert recipient_before == {k: getattr(copy, k) for k in recipient_before}
    original = next(row for row in main.list_tasks(staff, s) if row.id == t.id)
    assert original.handed_over and original.assigned_to_name == admin.name
    with pytest.raises(HTTPException) as err:
        main.reassign_task(t.id, schemas.TaskReassign(owner_id=admin.id), admin, s)
    assert err.value.status_code == 409
    assert main.start_task(t.id, schemas.TaskStart(), staff, s).status == 'running'
    s.add(models.TaskTypeOption(name=t.task_type, is_billable=True)); s.commit()
    completed = main.submit_task(t.id, schemas.TaskSubmit(note='Handed over', period_type='year', period_year=2026), staff, s)
    assert completed.status == 'submitted' and completed.assigned_to_name == admin.name
    assert next(row for row in main.list_tasks(staff, s) if row.id == t.id).assigned_to_name == admin.name


def test_empty_transfer_label_and_hidden_superadmin(setup_correction):
    s, staff, admin, sa, old, new, other_pod, shared, internal, foreign = setup_correction
    t = make_task(s, sa, shared, status='todo', segments=[])
    result = main.reassign_task(t.id, schemas.TaskReassign(owner_id=staff.id), sa, s)
    assert result.id == t.id
    row = next(row for row in main.list_tasks(staff, s) if row.id == t.id)
    assert not row.handed_over and row.reassigned_from_name == 'Another colleague'
    assert row.reassigned_from_id is None
    assert row.assigned_to_name is None
    assert next(row for row in main.list_tasks(admin, s) if row.id == t.id).reassigned_from_name == 'Another colleague'
    assert next(row for row in main.list_tasks(sa, s) if row.id == t.id).reassigned_from_name == sa.name
