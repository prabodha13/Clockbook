"""Native Planner. Release creates ordinary tasks atomically; no timer changes."""
import calendar
import re
import threading
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from typing import Literal
from pydantic import BaseModel, Field
from fastapi import HTTPException, Depends
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError
import models
import schemas
from database import SessionLocal, get_db


class Slot(BaseModel):
    name: str = Field(default='', max_length=240)
    owner_id: str = Field(min_length=1, max_length=128)
    template_task_id: str | None = None
    role: str = Field(default='', max_length=160)
    task_type: str = Field(default='', max_length=160)
    bank_account_id: str | None = None
    hours: float = Field(default=0, ge=0, le=10000, allow_inf_nan=False)


class Plan(BaseModel):
    name: str = Field(min_length=1, max_length=240)
    client_id: str = Field(min_length=1, max_length=128)
    start_date: date
    due_days: int = Field(default=0, ge=0, le=730)
    frequency: Literal['once','daily','weekly','fortnightly','monthly','bi_monthly','quarterly','half_yearly','annual','custom'] = 'once'
    interval: int = Field(default=1, ge=1, le=365)
    unit: Literal['days','weeks','months'] = 'days'
    period: Literal['current','previous'] = 'previous'
    period_months: int = Field(default=1, ge=1, le=12)
    period_unit: Literal['months','weeks','days'] = 'months'
    period_count: int = Field(default=1, ge=1, le=366)
    past_policy: Literal['upcoming','catch_up'] = 'upcoming'
    anchor_day: int | None = Field(default=None, ge=1, le=31)
    end_date: date | None = None
    template_id: str | None = None
    slots: list[Slot] = Field(min_length=1, max_length=100)


def add_months(d, n, anchor=None):
    y,m = divmod(d.year*12+d.month-1+n,12)
    m += 1
    return date(y,m,min(anchor or d.day,calendar.monthrange(y,m)[1]))


def next_date(d, p):
    days = {'daily':1,'weekly':7,'fortnightly':14}
    months = {'monthly':1,'bi_monthly':2,'quarterly':3,'half_yearly':6,'annual':12}
    if p.frequency in days: return d+timedelta(days=days[p.frequency])
    if p.frequency in months: return add_months(d,months[p.frequency],p.anchor_day or p.start_date.day)
    if p.frequency == 'custom':
        if p.unit == 'months': return add_months(d,p.interval,p.anchor_day or p.start_date.day)
        return d+timedelta(days=p.interval*(7 if p.unit=='weeks' else 1))
    return d


def first_release(p, today):
    d = p.start_date
    if p.frequency != "once" and p.past_policy == "upcoming":
        while d < today:
            d = next_date(d,p)
    if p.end_date and d > p.end_date:
        raise HTTPException(400, "No remaining occurrences before the end date")
    return d

def period_bounds(d,p):
    # Month-based accounting periods anchored to calendar month of release.
    if p.period_unit != 'months':
        first = d - timedelta(days=d.weekday()) if p.period_unit == 'weeks' else d
        length = timedelta(days=p.period_count * (7 if p.period_unit == 'weeks' else 1))
        if p.period == 'previous': first -= length
        return first, first + length - timedelta(days=1)
    first = d.replace(day=1)
    if p.period == 'previous': first=add_months(first,-p.period_months)
    return first,add_months(first,p.period_months)-timedelta(days=1)


def render(s,d,p,client):
    a,b=period_bounds(d,p)
    label=a.strftime('%B %Y') if a.month==b.month and a.year==b.year else (str(a.year) if a.month==1 and b.month==12 and a.year==b.year else a.strftime('%b %Y')+' – '+b.strftime('%b %Y'))
    if p.period_unit != 'months': label=a.isoformat() if a==b else a.isoformat()+' – '+b.isoformat()
    vals={'client':client,'period':label,'month':a.strftime('%B'),'year':str(b.year),'quarter':str((a.month-1)//3+1),'period_start':a.isoformat(),'period_end':b.isoformat(),'financial_year':str(b.year),'week':str(d.isocalendar().week)}
    def sub(m):
        if m[1] not in vals: raise HTTPException(400,'Unknown placeholder: '+m[1])
        return vals[m[1]]
    value=re.sub(r'\{\{([a-z_]+)\}\}',sub,s).strip()
    if not value or len(value)>240 or '{{' in value or '}}' in value: raise HTTPException(400,'Invalid work or task name')
    return value


def client_allowed(member, client):
    return bool(client and client.tenant_id == member.tenant_id and (not client.pod_id or member.role == 'super_admin' or member.pod_id == client.pod_id or (member.role == 'admin' and not member.pod_id)))


def visible_member(actor, target, core):
    return bool(target and target.tenant_id==actor.tenant_id and (target.id==actor.id or core._member_in_admin_scope(actor,target)))


def validate(db,actor,p,core):
    client=db.get(models.Client,p.client_id)
    if not client or client.tenant_id!=actor.tenant_id or not client_allowed(actor,client):
        raise HTTPException(403,'Client unavailable in your scope')
    if p.start_date.year<1901 or p.start_date.year>2098 or (p.end_date and p.end_date<p.start_date): raise HTTPException(400,'Invalid schedule dates')
    render(p.name,p.start_date,p,client.name)
    template=db.get(models.Template,p.template_id) if p.template_id else None
    if p.template_id and (not template or template.tenant_id != actor.tenant_id): raise HTTPException(400,'Template unavailable')
    # Planner may customise the selected template without mutating its definition.
    # Retained template tasks still use the authoritative template rules.
    seen_template_slots = set()
    for slot in p.slots:
        target=db.get(models.Member,slot.owner_id)
        if not visible_member(actor,target,core) or not client_allowed(target,client): raise HTTPException(403,'Assignee unavailable for this client')
        tt=db.get(models.TemplateTask,slot.template_task_id) if slot.template_task_id else None
        if slot.template_task_id and (not template or not tt or tt.template_id!=template.id): raise HTTPException(400,'Invalid template task')
        if tt:
            key = (tt.id, slot.bank_account_id if tt.requires_bank_account else None)
            if key in seen_template_slots: raise HTTPException(400,'Duplicate template task or bank account: '+tt.name)
            seen_template_slots.add(key)
        else: render(slot.name,p.start_date,p,client.name)
        role=tt.role if tt else slot.role
        typ=tt.task_type if tt else slot.task_type
        core._validate_configured_role_and_task_type(db,role or '',typ or '')
        if core._is_builtin_task_type_name(typ or ''): raise HTTPException(400,'Special activity types must use their existing workflow')
        if tt and tt.requires_bank_account and not slot.bank_account_id: raise HTTPException(400,'Select a bank account for '+tt.name)
        if slot.bank_account_id:
            bank=db.get(models.BankAccount,slot.bank_account_id)
            if not bank or bank.client_id!=client.id: raise HTTPException(400,'Invalid bank account')
    return client


def local_today(actor):
    try: return datetime.now(ZoneInfo(actor.timezone_name or 'UTC')).date()
    except Exception: return datetime.utcnow().date()


def period_fields(tt, slot, p, a,b,db):
    opt=db.query(models.TaskTypeOption).filter_by(name=slot.task_type).first() if not tt else None
    allowed=(tt.period_types if tt else (opt.period_types if opt and opt.is_billable else [])) or []
    if p.period_unit != 'months':
        if a==b and 'daily' in allowed: return dict(period_type='daily',period_start=a.isoformat())
        if 'custom' in allowed: return dict(period_type='custom',period_start=a.isoformat(),period_end=b.isoformat())
        return {}
    if 'monthly' in allowed and p.period_months==1: return dict(period_type='monthly',period_year=a.year,period_number=a.month)
    if 'bi_monthly' in allowed and p.period_months==2 and a.month%2==1: return dict(period_type='bi_monthly',period_year=a.year,period_number=(a.month+1)//2)
    if 'quarterly' in allowed and p.period_months==3 and (a.month-1)%3==0: return dict(period_type='quarterly',period_year=a.year,period_number=(a.month-1)//3+1)
    if 'year' in allowed and p.period_months==12 and a.month==1: return dict(period_type='year',period_year=a.year)
    if 'custom' in allowed: return dict(period_type='custom',period_start=a.isoformat(),period_end=b.isoformat())
    return {} # existing completion form enforces any outstanding required period


def release(db,schedule,actor,core):
    p=Plan.model_validate(schedule.spec)
    d=schedule.next_date
    client=validate(db,actor,p,core)
    a,b=period_bounds(d,p)
    work=models.PlannerWorkItem(tenant_id=schedule.tenant_id,schedule_id=schedule.id,source='native',source_key=f'{schedule.id}:{d.isoformat()}',planned_date=d,due_date=d+timedelta(days=p.due_days),name=render(p.name,d,p,client.name),client_id=client.id,period_start=a,period_end=b)
    db.add(work); db.flush() # unique constraint reserves occurrence before creating tasks
    links=[]
    for slot in p.slots:
        tt=db.get(models.TemplateTask,slot.template_task_id) if slot.template_task_id else None
        task=core._create_task_record(schemas.TaskCreate(client_id=client.id,owner_id=slot.owner_id,name=tt.name if tt else render(slot.name,d,p,client.name),role=(tt.role or '') if tt else slot.role,task_type=(tt.task_type or '') if tt else slot.task_type,source_template_task_id=slot.template_task_id,bank_account_id=slot.bank_account_id,**period_fields(tt,slot,p,a,b,db)),actor,db,commit=False)
        links.append({'task_id':task.id,'owner_id':slot.owner_id,'name':task.name,'hours':slot.hours})
    work.task_links=links
    nxt=next_date(d,p)
    if p.frequency=='once' or (p.end_date and nxt>p.end_date): schedule.state='ended'
    else: schedule.next_date=nxt
    schedule.error=''
    db.commit()


def run_due(core):
    # Discover globally using a separate unscoped session; each release is tenant-scoped.
    with SessionLocal() as db:
        ids=db.query(models.PlannerSchedule.id,models.PlannerSchedule.tenant_id).join(models.Tenant,models.Tenant.id==models.PlannerSchedule.tenant_id).filter(models.Tenant.status=='active',models.PlannerSchedule.state=='active',models.PlannerSchedule.next_date<=datetime.utcnow().date()+timedelta(days=1)).all()
    for sid,tenant in ids:
        for _ in range(10): # bounded catch-up per cycle
            with SessionLocal() as db:
                db.info['tenant_id']=tenant
                try:
                    if db.bind.dialect.name=='postgresql': db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:key))'),{'key':'planner:'+sid})
                    s=db.get(models.PlannerSchedule,sid)
                    if not s or s.state!='active': break
                    actor=db.get(models.Member,s.creator_id)
                    if not actor: raise HTTPException(400,'Schedule creator no longer exists')
                    if s.next_date>local_today(actor): break
                    db.info['actor_member_id']=actor.id
                    release(db,s,actor,core)
                except (IntegrityError,StaleDataError): db.rollback(); break
                except Exception as exc:
                    db.rollback()
                    s=db.get(models.PlannerSchedule,sid)
                    if s and s.state=='active':
                        s.state='paused'; s.error=str(exc.detail)[:240] if isinstance(exc,HTTPException) else 'Generation failed; review schedule and logs.'
                        try: db.commit()
                        except Exception: db.rollback()
                    core.logger.exception('Planner release failed for %s',sid)
                    break


def worker(core,stop):
    while not stop.is_set():
        try: run_due(core)
        except Exception: core.logger.exception('Planner scheduler cycle failed')
        stop.wait(30)


def start_worker(core):
    stop=threading.Event()
    thread=threading.Thread(target=worker,args=(core,stop),daemon=True,name='clockbook-planner')
    thread.start()
    return stop,thread


def schedule_visible(db,actor,s,core):
    if s.tenant_id!=actor.tenant_id: return False
    client=db.get(models.Client,s.client_id)
    if not client or not client_allowed(actor,client): return False
    return all(visible_member(actor,db.get(models.Member,x['owner_id']),core) for x in s.spec['slots'])


def serialize(s):
    return dict(id=s.id,version=s.version,spec=s.spec,next_date=s.next_date,state=s.state,error=s.error)


def expanded_links(db, initial):
    # Existing reassignment preserves original time and creates a successor task.
    # Read its existing audit trail without changing reassignment behaviour.
    result=[]
    seen=set()
    for link in initial:
        current=dict(link)
        while current['task_id'] not in seen:
            seen.add(current['task_id'])
            result.append(current)
            event=db.query(models.AuditEvent).filter_by(entity_type='TaskInstance',entity_id=current['task_id'],action='task_reassignment_split').first()
            if not event or not event.changes.get('new_task_id'): break
            current=dict(current,task_id=event.changes['new_task_id'],owner_id=event.changes.get('new_owner_id',current['owner_id']),hours=0)
    return result


def register(app,core):
    @app.get('/api/planner')
    def list_planner(actor=Depends(core.get_current_member),db=Depends(get_db)):
        schedules=[s for s in db.query(models.PlannerSchedule).all() if schedule_visible(db,actor,s,core)]
        works=[]
        for w in db.query(models.PlannerWorkItem).order_by(models.PlannerWorkItem.planned_date.desc()).limit(1000).all():
            client=db.get(models.Client,w.client_id)
            if not client or not client_allowed(actor,client): continue
            links=[]
            for link in expanded_links(db,w.task_links):
                task=db.get(models.TaskInstance,link['task_id'])
                owner=db.get(models.Member,task.owner_id if task else link['owner_id'])
                if not visible_member(actor,owner,core): continue
                if task and actor.role=='admin' and actor.pod_id and task.status=='submitted' and task.submitted_pod_id!=actor.pod_id: continue
                links.append(dict(link,owner_id=task.owner_id if task else link['owner_id'],status=task.status if task else 'removed',actual_hours=core._insights_task_seconds(task)/3600 if task else 0))
            if links: works.append(dict(id=w.id,name=w.name,client_id=w.client_id,planned_date=w.planned_date,due_date=w.due_date,period_start=w.period_start,period_end=w.period_end,tasks=links))
        return {'schedules':[serialize(s) for s in schedules],'work_items':works}

    @app.post('/api/planner',status_code=201)
    def create(p:Plan,actor=Depends(core.get_current_member),db=Depends(get_db)):
        validate(db,actor,p,core)
        p.anchor_day=p.start_date.day
        s=models.PlannerSchedule(tenant_id=actor.tenant_id,creator_id=actor.id,client_id=p.client_id,spec=p.model_dump(mode='json'),next_date=first_release(p,local_today(actor)),state='active')
        db.add(s); db.commit(); return serialize(s)

    def managed(db,actor,sid,version):
        if db.bind.dialect.name=='postgresql': db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:key))'),{'key':'planner:'+sid})
        s=db.get(models.PlannerSchedule,sid)
        if not s or not schedule_visible(db,actor,s,core) or (s.creator_id!=actor.id and actor.role not in ('admin','super_admin')): raise HTTPException(404,'Schedule unavailable')
        if s.version!=version: raise HTTPException(409,'Schedule changed; refresh and try again')
        return s

    @app.put('/api/planner/{sid}')
    def edit(sid:str,p:Plan,version:int,actor=Depends(core.get_current_member),db=Depends(get_db)):
        s=managed(db,actor,sid,version)
        if s.state=='ended': raise HTTPException(409,'Ended schedules cannot be edited')
        validate(db,actor,p,core)
        if p.start_date==s.next_date and p.frequency==s.spec['frequency']:
            p.anchor_day=s.spec.get('anchor_day') or date.fromisoformat(s.spec['start_date']).day
        else: p.anchor_day=p.start_date.day
        release_date=first_release(p,local_today(actor))
        if db.query(models.PlannerWorkItem.id).filter(models.PlannerWorkItem.schedule_id==s.id,models.PlannerWorkItem.planned_date>=release_date).first(): raise HTTPException(409,'Choose a date after the latest generated occurrence')
        s.spec=p.model_dump(mode='json'); s.client_id=p.client_id; s.creator_id=actor.id; s.next_date=release_date; s.error=''; db.commit(); return serialize(s)

    @app.patch('/api/planner/{sid}')
    def change(sid:str,version:int,state:Literal['active','paused','ended'],actor=Depends(core.get_current_member),db=Depends(get_db)):
        s=managed(db,actor,sid,version)
        if s.state=='ended': raise HTTPException(409,'Ended schedules cannot be reopened')
        if state=='active': validate(db,actor,Plan.model_validate(s.spec),core); s.creator_id=actor.id; s.error=''
        s.state=state; db.commit(); return serialize(s)
