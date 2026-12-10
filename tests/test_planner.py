from datetime import date, timedelta
import pytest
from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
import main, models, planner
from test_unsubmitted_task_client_correction import setup_correction


def endpoint(path,method):
    return next(r.endpoint for r in main.app.routes if getattr(r,'path',None)==path and method in getattr(r,'methods',set()))


def plan(client, staff, **overrides):
    data=dict(name='Bookkeeping {{period}}',client_id=client.id,start_date=planner.local_today(staff),frequency='monthly',period='previous',period_months=1,due_days=5,slots=[dict(name='Bank {{period}}',owner_id=staff.id,hours=2)])
    data.update(overrides)
    return planner.Plan(**data)


def test_date_and_period():
    p=planner.Plan(name='VAT {{period}}',client_id='c',start_date=date(2027,1,31),frequency='monthly',slots=[dict(name='VAT',owner_id='m')])
    assert planner.next_date(date(2027,1,31),p)==date(2027,2,28)
    assert planner.next_date(date(2027,2,28),p)==date(2027,3,31)
    p.period_months=2
    assert planner.period_bounds(date(2027,1,31),p)==(date(2026,11,1),date(2026,12,31))
    assert planner.render(p.name,date(2027,1,31),p,'Client')=='VAT Nov 2026 – Dec 2026'
    with pytest.raises(HTTPException): planner.render('{{unknown}}',date(2027,1,31),p,'Client')


def test_release_to_existing_todo_and_no_duplicate(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    p=plan(client,staff)
    result=endpoint('/api/planner','POST')(p,admin,db)
    schedule=db.get(models.PlannerSchedule,result['id'])
    original_date=schedule.next_date
    assert not db.query(models.TaskInstance).filter_by(owner_id=staff.id).count()
    planner.run_due(main)
    db.expire_all()
    work=db.query(models.PlannerWorkItem).filter_by(schedule_id=schedule.id).one()
    task=db.get(models.TaskInstance,work.task_links[0]['task_id'])
    assert task.status=='todo' and task.segments==[] and task.owner_id==staff.id and task.adjusted_seconds is None
    assert work.due_date==original_date+timedelta(days=5)
    assert any(t.id==task.id for t in main.list_tasks(staff,db))
    planner.run_due(main)
    db.expire_all()
    assert db.query(models.PlannerWorkItem).filter_by(schedule_id=schedule.id).count()==1
    assert db.query(models.TaskInstance).filter_by(owner_id=staff.id).count()==1
    schedule.next_date=original_date; db.commit()
    with pytest.raises(IntegrityError): planner.release(db,schedule,admin,main)
    db.rollback()
    assert db.query(models.TaskInstance).filter_by(owner_id=staff.id).count()==1
    result=endpoint('/api/planner','GET')(staff,db)
    assert result['work_items'][0]['tasks'][0]['actual_hours']==0


def test_pod_and_tenant_and_pause(setup_correction):
    db,staff,admin,sa,client,new,other,shared,internal,foreign=setup_correction
    for cid in (other.id,foreign[0]):
        with pytest.raises(HTTPException): planner.validate(db,admin,plan(client,staff,client_id=cid),main)
    with pytest.raises(HTTPException): planner.validate(db,staff,plan(client,admin),main)
    p=plan(client,staff,start_date=planner.local_today(staff)+timedelta(days=5))
    result=endpoint('/api/planner','POST')(p,admin,db)
    changed=endpoint('/api/planner/{sid}','PATCH')(result['id'],result['version'],'paused',admin,db)
    assert changed['state']=='paused'
    with pytest.raises(HTTPException) as err: endpoint('/api/planner/{sid}','PATCH')(result['id'],result['version'],'active',admin,db)
    assert err.value.status_code==409
    planner.run_due(main)
    assert not db.query(models.PlannerWorkItem).filter_by(schedule_id=result['id']).count()


def test_template_validation_and_snapshot(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    t=models.Template(name='Standard bookkeeping',field='Bookkeeping'); db.add(t); db.flush()
    tt=models.TemplateTask(template_id=t.id,name='Reconcile bank',requires_bank_account=True,period_types=['monthly'],period_required=True); db.add(tt)
    bank=models.BankAccount(client_id=client.id,name='Main bank'); db.add(bank); db.commit()
    p=plan(client,staff,frequency='once',template_id=t.id,slots=[dict(owner_id=staff.id,template_task_id=tt.id,hours=2)])
    with pytest.raises(HTTPException): planner.validate(db,admin,p,main)
    p.slots[0].bank_account_id=bank.id
    s=endpoint('/api/planner','POST')(p,admin,db)
    planner.run_due(main); db.expire_all()
    w=db.query(models.PlannerWorkItem).filter_by(schedule_id=s['id']).one()
    task=db.get(models.TaskInstance,w.task_links[0]['task_id'])
    assert task.source_template_task_id==tt.id and task.bank_account_id==bank.id and task.period_type=='monthly' and task.period_required
    tt.name='Updated'; db.commit()
    assert task.name=='Reconcile bank'
    assert db.get(models.PlannerSchedule,s['id']).state=='ended'


def test_week_period_and_handover(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    p=plan(client,staff,period_unit='weeks',period_count=2,frequency='once')
    assert planner.period_bounds(date(2027,1,6),p)==(date(2026,12,21),date(2027,1,3))
    s=endpoint('/api/planner','POST')(p,admin,db)
    planner.run_due(main);db.expire_all()
    w=db.query(models.PlannerWorkItem).filter_by(schedule_id=s['id']).one()
    t=db.get(models.TaskInstance,w.task_links[0]['task_id']);t.adjusted_seconds=3600;db.commit()
    import schemas
    new=main.reassign_task(t.id,schemas.TaskReassign(owner_id=admin.id),admin,db)
    links=planner.expanded_links(db,w.task_links)
    assert [x['task_id'] for x in links]==[t.id,new.id]
    assert sum(x['hours'] for x in links)==2
