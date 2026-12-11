from datetime import timedelta
import pytest
from fastapi import HTTPException
import main, models, planner
from test_planner import endpoint, plan
from test_unsubmitted_task_client_correction import setup_correction


def test_member_cannot_manage_automations_but_keeps_work_metadata(setup_correction):
    db, staff, admin, sa, client, *_ = setup_correction
    p = plan(client, staff)
    create = endpoint('/api/planner', 'POST')
    with pytest.raises(HTTPException) as exc:
        create(p, staff, db)
    assert exc.value.status_code == 403
    # Simulate an existing schedule created before the restriction was introduced.
    s = planner.prepare_schedule(db, staff, p, main)
    db.add(s); db.commit()
    sid, version = s.id, s.version
    for path, method, args in [
        ('/api/planner/{sid}', 'PUT', (sid,p,version)),
        ('/api/planner/{sid}', 'PATCH', (sid,version,'paused')),
        ('/api/planner/{sid}/restart','POST',(sid,p,version)),
        ('/api/planner/{sid}/duplicate','POST',(sid,p,version)),
        ('/api/planner/{sid}','DELETE',(sid,version,True)),
        ('/api/planner/bulk','POST',(planner.BulkPlans(plans=[p,p]),)),
    ]:
        with pytest.raises(HTTPException) as exc:
            endpoint(path,method)(*args,staff,db)
        assert exc.value.status_code == 403
    assert db.get(models.PlannerSchedule,sid).state == 'active'
    # Existing member-owned schedules still generate tasks with the original scope.
    planner.run_due(main); db.expire_all()
    read = endpoint('/api/planner','GET')
    data = read(staff,db)
    assert data['schedules'] == []
    assert len(data['work_items']) == 1
    tid = data['work_items'][0]['tasks'][0]['task_id']
    assert any(t.id == tid for t in main.list_tasks(staff,db))
    assert len(read(admin,db,include_work=False)['schedules']) == 1
    s = db.get(models.PlannerSchedule,sid)
    assert endpoint('/api/planner/{sid}','PATCH')(sid,s.version,'paused',admin,db)['state'] == 'paused'
    assert db.get(models.TaskInstance,tid).status == 'todo'


def test_automation_admin_scope_preserved(setup_correction):
    db, staff, admin, sa, client, new, other, shared, internal, foreign = setup_correction
    create = endpoint('/api/planner','POST')
    p = plan(client,staff,start_date=planner.local_today(staff)+timedelta(days=5))
    created = create(p,admin,db)
    assert created['spec']['client_id'] == client.id
    for cid in (other.id,foreign[0]):
        with pytest.raises(HTTPException) as exc:
            create(plan(client,staff,client_id=cid),admin,db)
        assert exc.value.status_code == 403
    outside = create(plan(other,sa,start_date=p.start_date),sa,db)
    with pytest.raises(HTTPException) as exc:
        endpoint('/api/planner/{sid}','PATCH')(outside['id'],outside['version'],'paused',admin,db)
    assert exc.value.status_code == 404
    admin.pod_id = None; db.commit()
    assert create(plan(shared,staff,start_date=p.start_date),admin,db)['spec']['client_id'] == shared.id
