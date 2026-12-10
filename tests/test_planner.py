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


def test_customised_template_release(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    t=models.Template(name='Standard bookkeeping',field='Bookkeeping'); db.add(t); db.flush()
    bank_task=models.TemplateTask(template_id=t.id,name='Reconcile bank',requires_bank_account=True,period_types=['monthly'],period_required=True)
    omitted=models.TemplateTask(template_id=t.id,name='Not needed')
    db.add_all([bank_task,omitted]); db.flush()
    a=models.BankAccount(client_id=client.id,name='Main bank'); b=models.BankAccount(client_id=client.id,name='Second bank'); db.add_all([a,b]); db.commit()
    p=plan(client,staff,template_id=t.id,slots=[dict(owner_id=staff.id,template_task_id=bank_task.id,bank_account_id=a.id,hours=2),dict(owner_id=staff.id,template_task_id=bank_task.id,bank_account_id=b.id,hours=1),dict(owner_id=staff.id,name='Extra {{period}}',hours=.5)])
    planner.validate(db,admin,p,main)
    p.slots[1].bank_account_id=a.id
    with pytest.raises(HTTPException): planner.validate(db,admin,p,main)
    p.slots[1].bank_account_id=b.id
    s=endpoint('/api/planner','POST')(p,admin,db)
    planner.run_due(main); db.expire_all()
    schedule=db.get(models.PlannerSchedule,s['id'])
    w=db.query(models.PlannerWorkItem).filter_by(schedule_id=s['id']).one()
    tasks=[db.get(models.TaskInstance,x['task_id']) for x in w.task_links]
    assert len(tasks)==3 and {x.bank_account_id for x in tasks if x.source_template_task_id}=={a.id,b.id}
    assert all(x.period_required for x in tasks if x.source_template_task_id)
    assert not any(x.name=='Not needed' for x in tasks)
    assert len(db.get(models.Template,t.id).tasks)==2
    planner.release(db,schedule,admin,main)
    assert db.query(models.PlannerWorkItem).filter_by(schedule_id=s['id']).count()==2
    assert db.query(models.TaskInstance).filter_by(owner_id=staff.id).count()==6


def test_customised_template_rejects_other_template_task(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    a=models.Template(name='One',field='Bookkeeping'); b=models.Template(name='Two',field='Bookkeeping'); db.add_all([a,b]); db.flush()
    tt=models.TemplateTask(template_id=b.id,name='Other task'); db.add(tt); db.commit()
    p=plan(client,staff,template_id=a.id,slots=[dict(owner_id=staff.id,template_task_id=tt.id)])
    with pytest.raises(HTTPException): planner.validate(db,admin,p,main)


def test_past_release_policy(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    today=planner.local_today(admin)
    start=today-timedelta(days=10)
    for policy in ('upcoming','catch_up'):
        p=plan(client,staff,start_date=start,frequency='weekly',past_policy=policy)
        result=endpoint('/api/planner','POST')(p,admin,db)
        assert result['next_date']==(start+timedelta(days=14) if policy=='upcoming' else start)
    p=plan(client,staff,start_date=start,frequency='once')
    result=endpoint('/api/planner','POST')(p,admin,db)
    assert result['next_date']==start
    p=plan(client,staff,start_date=start,frequency='weekly',end_date=start)
    with pytest.raises(HTTPException): endpoint('/api/planner','POST')(p,admin,db)


def test_past_release_keeps_month_anchor():
    p=planner.Plan(name='VAT',client_id='c',start_date=date(2026,1,31),frequency='monthly',slots=[dict(name='VAT',owner_id='m')])
    assert planner.first_release(p,date(2026,2,1))==date(2026,2,28)
    assert planner.first_release(p,date(2026,3,1))==date(2026,3,31)


def test_past_occurrences_release_only_when_requested(setup_correction):
    db,staff,admin,sa,client,*_=setup_correction
    today=planner.local_today(admin)
    ids={}
    for policy in ('upcoming','catch_up'):
        p=plan(client,staff,start_date=today-timedelta(days=10),frequency='weekly',past_policy=policy)
        ids[policy]=endpoint('/api/planner','POST')(p,admin,db)['id']
    for _ in range(2): planner.run_due(main)
    db.expire_all()
    assert db.query(models.PlannerWorkItem).filter_by(schedule_id=ids['upcoming']).count()==0
    works=db.query(models.PlannerWorkItem).filter_by(schedule_id=ids['catch_up']).order_by(models.PlannerWorkItem.planned_date).all()
    assert [w.planned_date for w in works]==[today-timedelta(days=10),today-timedelta(days=3)]
    assert db.get(models.PlannerSchedule,ids['catch_up']).next_date==today+timedelta(days=4)
    assert all(db.get(models.TaskInstance,w.task_links[0]['task_id']).status=='todo' for w in works)
