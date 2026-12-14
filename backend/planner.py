"""Native Planner. Release creates ordinary tasks atomically; no timer changes."""
import calendar
import json
import re
import threading
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from typing import Literal
from pydantic import BaseModel, Field, ConfigDict
from fastapi import HTTPException, Depends
from sqlalchemy import text, func, inspect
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


class SchedulePattern(BaseModel):
    name: str = Field(min_length=1, max_length=240)
    due_days: int = Field(default=0, ge=0, le=730)
    frequency: Literal['once','daily','weekly','fortnightly','monthly','bi_monthly','quarterly','half_yearly','annual','custom'] = 'once'
    interval: int = Field(default=1, ge=1, le=365)
    unit: Literal['days','weeks','months'] = 'days'
    period: Literal['current','previous'] = 'previous'
    period_months: int = Field(default=1, ge=1, le=12)
    period_unit: Literal['months','weeks','days'] = 'months'
    period_count: int = Field(default=1, ge=1, le=366)
    template_id: str | None = None


class Plan(SchedulePattern):
    client_id: str = Field(min_length=1, max_length=128)
    start_date: date
    past_policy: Literal['upcoming','catch_up'] = 'upcoming'
    anchor_day: int | None = Field(default=None, ge=1, le=31)
    end_date: date | None = None
    slots: list[Slot] = Field(min_length=1, max_length=100)
    schedule_template_id: str | None = Field(default=None, max_length=128)


class PresetSlot(BaseModel):
    model_config = ConfigDict(extra='forbid')
    name: str = Field(default='', max_length=240)
    template_task_id: str | None = None
    role: str = Field(default='', max_length=160)
    task_type: str = Field(default='', max_length=160)


class PresetSpec(SchedulePattern):
    model_config = ConfigDict(extra='forbid')
    example_release_date: date | None = None
    slots: list[PresetSlot] = Field(default_factory=list, max_length=100)


class PresetInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    name: str = Field(min_length=1, max_length=160)
    spec: PresetSpec


class BulkPlans(BaseModel):
    plans: list[Plan] = Field(min_length=2, max_length=50)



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


def lock_native_policy(db, tenant_id):
    # Same transaction lock used by the workspace setting and native generation.
    if db.bind.dialect.name == 'postgresql':
        db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:key))'), {'key': 'planner-native-policy:' + tenant_id})


def native_automations_enabled(db, tenant_id):
    row = db.query(models.TenantSetting).filter_by(tenant_id=tenant_id, key='karbon_planner_policy').populate_existing().first()
    try:
        data = json.loads(row.value) if row else {}
        return not (isinstance(data, dict) and data.get('native_automations_enabled') is False)
    except (TypeError, ValueError):
        return True


def require_native_enabled(db, tenant_id):
    lock_native_policy(db, tenant_id)
    if not native_automations_enabled(db, tenant_id):
        raise HTTPException(409, 'Native Automations are disabled in workspace integration settings')


def run_due(core):
    # Discover globally using a separate unscoped session; each release is tenant-scoped.
    with SessionLocal() as db:
        ids=db.query(models.PlannerSchedule.id,models.PlannerSchedule.tenant_id).join(models.Tenant,models.Tenant.id==models.PlannerSchedule.tenant_id).filter(models.Tenant.status=='active',models.PlannerSchedule.state=='active',models.PlannerSchedule.next_date<=datetime.utcnow().date()+timedelta(days=1)).all()
    disabled_tenants = set()
    for sid,tenant in ids:
        if tenant in disabled_tenants: continue
        for _ in range(10): # bounded catch-up per cycle
            with SessionLocal() as db:
                db.info['tenant_id']=tenant
                try:
                    if db.bind.dialect.name=='postgresql': db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:key))'),{'key':'planner:'+sid})
                    s=db.get(models.PlannerSchedule,sid)
                    if not s or s.state!='active': break
                    lock_native_policy(db, tenant)
                    if not native_automations_enabled(db, tenant):
                        disabled_tenants.add(tenant)
                        break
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


def imported_karbon_work(db, actor, core):
    """Local imported work only; no Karbon calls and no invented deadline/period."""
    # Restrict candidate parents by current client visibility before reading task links.
    q = db.query(models.KarbonPlannerWork).join(models.Client, models.Client.id == models.KarbonPlannerWork.client_id).filter(
        models.KarbonPlannerWork.tenant_id == actor.tenant_id, models.Client.tenant_id == actor.tenant_id)
    if actor.role != 'super_admin' and not (actor.role == 'admin' and not actor.pod_id):
        q = q.filter((models.Client.pod_id == actor.pod_id) | models.Client.pod_id.is_(None))
    parents = q.order_by(models.KarbonPlannerWork.created_at.desc()).all()
    if not parents:
        return []
    # Batch-load task and reassignment data instead of issuing a query per task.
    root_ids = {link['task_id'] for w in parents for link in (w.task_links or []) if link.get('task_id')}
    lineage, seen, frontier = {}, set(), set(root_ids)
    while frontier:
        batch_ids = list(frontier - seen)
        if not batch_ids: break
        seen.update(batch_ids)
        next_ids = set()
        for offset in range(0, len(batch_ids), 500):
            batch = batch_ids[offset:offset+500]
            events = db.query(models.AuditEvent.entity_id, models.AuditEvent.changes).filter(
                models.AuditEvent.tenant_id == actor.tenant_id, models.AuditEvent.entity_type == 'TaskInstance',
                models.AuditEvent.action == 'task_reassignment_split', models.AuditEvent.entity_id.in_(batch)).all()
            for key, changes in events:
                if isinstance(changes, dict) and isinstance(changes.get('new_task_id'), str):
                    lineage[key] = changes['new_task_id']
                    next_ids.add(lineage[key])
        frontier = next_ids - seen
    rows = {}
    ids = list(seen)
    for offset in range(0, len(ids), 500):
        batch = ids[offset:offset+500]
        for task, owner in db.query(models.TaskInstance, models.Member).join(models.Member, models.Member.id == models.TaskInstance.owner_id).filter(
                models.TaskInstance.tenant_id == actor.tenant_id, models.Member.tenant_id == actor.tenant_id, models.TaskInstance.id.in_(batch)).all():
            if task.status == 'deleted' or not visible_member(actor, owner, core): continue
            if actor.role == 'admin' and actor.pod_id and task.status == 'submitted' and task.submitted_pod_id != actor.pod_id: continue
            rows[task.id] = task
    output = []
    for w in parents:
        links, handled = [], set()
        for link in w.task_links or []:
            key = link.get('task_id')
            while key and key not in handled:
                handled.add(key)
                task = rows.get(key)
                if task and task.client_id == w.client_id:
                    links.append(dict(task_id=task.id, owner_id=task.owner_id, name=task.name, hours=0, status=task.status,
                                      actual_hours=core._insights_task_seconds(task)/3600))
                key = lineage.get(key)
        if links:
            output.append(dict(id=w.id, name=w.name, client_id=w.client_id, source='karbon', planned_date=w.start_date,
                               due_date=w.due_date, period_start=None, period_end=None, tasks=links,
                               # Only expose the external key for the actor's own complete group.
                               # The return endpoint still revalidates live assignment and all history.
                               karbon_work_key=w.work_key if {link['task_id'] for link in links} == {link.get('task_id') for link in w.task_links or []}
                               and all(link['owner_id'] == actor.id for link in links) else None))
    return output


def is_planner_task(db, task):
    """Recognise original and reassigned tasks, including changed client IDs."""
    ids = {task.id}
    current = task.id
    while True:
        previous = db.query(models.AuditEvent.entity_id).filter(
            models.AuditEvent.tenant_id == task.tenant_id,
            models.AuditEvent.entity_type == 'TaskInstance',
            models.AuditEvent.action == 'task_reassignment_split',
            models.AuditEvent.changes['new_task_id'].as_string() == current,
        ).first()
        if not previous or not previous[0] or previous[0] in ids:
            break
        current = previous[0]
        ids.add(current)
    for (links,) in db.query(models.PlannerWorkItem.task_links).filter_by(tenant_id=task.tenant_id).yield_per(100):
        if any(link.get('task_id') in ids for link in (links or [])):
            return True
    for (links,) in db.query(models.KarbonPlannerWork.task_links).filter_by(tenant_id=task.tenant_id).yield_per(100):
        if any(link.get('task_id') in ids for link in (links or [])):
            return True
    return False


def has_time_history(db, task):
    # Preserve even time reduced to zero, an open timer or an immutable recovery audit.
    if task.segments or (task.adjusted_seconds or 0) != 0:
        return True
    return db.query(models.TimeIntegrityAuditEntry.id).filter_by(
        tenant_id=task.tenant_id, task_id=task.id).first() is not None


def ensure_preset_usage_column(conn):
    # Called under the application's existing startup migration lock.
    if 'used' not in {c['name'] for c in inspect(conn).get_columns('planner_schedule_templates')}:
        conn.execute(text('ALTER TABLE planner_schedule_templates ADD COLUMN used BOOLEAN NOT NULL DEFAULT TRUE'))


def can_manage_automations(actor):
    return actor.role in ('admin', 'super_admin')


def require_automation_manager(actor):
    if not can_manage_automations(actor):
        raise HTTPException(403, 'Only administrators can manage automations')


def can_manage_presets(actor):
    # These are shared across the tenant, not owned by a particular pod.
    return actor.role == 'super_admin' or (actor.role == 'admin' and not actor.pod_id)


def require_preset_manager(actor):
    if not can_manage_presets(actor):
        raise HTTPException(403, 'Only unrestricted administrators can manage shared schedule templates')


def validate_preset(db, actor, payload, core):
    name = payload.name.strip()
    if not name or len(name.casefold()) > 160:
        raise HTTPException(400, 'Enter a valid schedule template name')
    spec = payload.spec
    if spec.example_release_date and not 1901 <= spec.example_release_date.year <= 2098:
        raise HTTPException(400, 'Invalid example release date')
    sample = Plan(**spec.model_dump(exclude={'slots', 'example_release_date'}), client_id='preview',
                  start_date=spec.example_release_date or local_today(actor), slots=[Slot(**s.model_dump(), owner_id=actor.id) for s in spec.slots] or [Slot(name='Example task',owner_id=actor.id)])
    render(sample.name, sample.start_date, sample, 'Example client')
    tpl = db.get(models.Template, spec.template_id) if spec.template_id else None
    if spec.template_id and (not tpl or tpl.tenant_id != actor.tenant_id):
        raise HTTPException(400, 'Task template unavailable')
    if tpl and not spec.slots:
        raise HTTPException(400, 'Select at least one task for the linked task template, or use a generic schedule template')
    seen = set()
    for slot in spec.slots:
        tt = db.get(models.TemplateTask, slot.template_task_id) if slot.template_task_id else None
        if slot.template_task_id:
            if not tpl or not tt or tt.tenant_id != actor.tenant_id or tt.template_id != tpl.id:
                raise HTTPException(400, 'Invalid template task')
            if tt.id in seen:
                raise HTTPException(400, 'Keep one reusable row per template task; select client bank accounts when planning')
            seen.add(tt.id)
        else:
            render(slot.name, sample.start_date, sample, 'Example client')
        role = tt.role if tt else slot.role
        typ = tt.task_type if tt else slot.task_type
        core._validate_configured_role_and_task_type(db, role or '', typ or '')
        if core._is_builtin_task_type_name(typ or ''):
            raise HTTPException(400, 'Special activity types must use their existing workflow')
    return name


def serialize_preset(p):
    return dict(id=p.id, name=p.name, version=p.version, spec=p.spec, archived=p.archived, used=p.used)


def lock_schedule_creation(db, actor):
    # Serialize new schedule creation, edits, and lifecycle changes per tenant on PG.
    if db.bind.dialect.name == 'postgresql':
        db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:key))'), {'key': 'planner-create:' + actor.tenant_id})


def plan_key(p):
    # Duplicate check for bulk and restart: same client, named work and recurrence/period rules.
    return (p.client_id, ' '.join(p.name.split()).casefold(), p.frequency,
            p.interval if p.frequency == 'custom' else None,
            p.unit if p.frequency == 'custom' else None, p.period, p.period_unit,
            p.period_months if p.period_unit == 'months' else p.period_count)


def period_is_unique(p):
    # For one work item per accounting period, a shifted release day must not
    # recreate the same period. Daily/weekly tasks intentionally sharing a
    # longer accounting period continue to use their distinct release dates.
    months={'monthly':1,'bi_monthly':2,'quarterly':3,'half_yearly':6,'annual':12}
    days={'daily':1,'weekly':7,'fortnightly':14}
    if p.frequency=='custom':
        if p.unit=='months': return p.period_unit=='months' and p.interval>=p.period_months
        interval_days=p.interval*(7 if p.unit=='weeks' else 1)
    elif p.frequency in months:
        return p.period_unit=='months' and months[p.frequency]>=p.period_months
    elif p.frequency in days: interval_days=days[p.frequency]
    else: return False
    return p.period_unit in ('days','weeks') and interval_days>=p.period_count*(7 if p.period_unit=='weeks' else 1)


def overlaps_history(db,actor,p,schedule_id,release_date):
    q=db.query(models.PlannerWorkItem.id).filter_by(tenant_id=actor.tenant_id,schedule_id=schedule_id)
    if q.filter(models.PlannerWorkItem.planned_date>=release_date).first(): return True
    if period_is_unique(p):
        a,b=period_bounds(release_date,p)
        return bool(q.filter(models.PlannerWorkItem.period_start==a,models.PlannerWorkItem.period_end==b).first())
    return False


def ensure_no_matching_schedule(db, actor, p, release_date, exclude_id=None):
    candidates = db.query(models.PlannerSchedule).filter_by(tenant_id=actor.tenant_id, client_id=p.client_id).all()
    for candidate in candidates:
        if candidate.id == exclude_id or plan_key(Plan.model_validate(candidate.spec)) != plan_key(p):
            continue
        if candidate.state in ('active', 'paused') or overlaps_history(db,actor,p,candidate.id,release_date):
            raise HTTPException(409, 'A matching schedule or generated occurrence already exists for this client')


def prepare_schedule(db, actor, p, core, guard_duplicates=False):
    require_native_enabled(db, actor.tenant_id)
    validate(db, actor, p, core)
    p.anchor_day = p.start_date.day
    release_date = first_release(p, local_today(actor))
    if guard_duplicates:
        ensure_no_matching_schedule(db, actor, p, release_date)
    if p.schedule_template_id:
        preset=db.query(models.PlannerScheduleTemplate).filter_by(id=p.schedule_template_id,tenant_id=actor.tenant_id).with_for_update().first()
        if not preset or preset.archived:
            raise HTTPException(409,'Schedule template unavailable; refresh and select an active template')
        preset.used=True
    return models.PlannerSchedule(tenant_id=actor.tenant_id, creator_id=actor.id, client_id=p.client_id,
            spec=p.model_dump(mode='json',exclude={'schedule_template_id'}), next_date=release_date, state='active')


def register(app,core):
    @app.get('/api/planner')
    def list_planner(actor=Depends(core.get_current_member),db=Depends(get_db),include_work:bool=True):
        schedules=[s for s in db.query(models.PlannerSchedule).all() if schedule_visible(db,actor,s,core)] if can_manage_automations(actor) else []
        works=[]
        for w in (db.query(models.PlannerWorkItem).filter_by(tenant_id=actor.tenant_id).order_by(models.PlannerWorkItem.planned_date.desc()).limit(1000).all() if include_work else []):
            client=db.get(models.Client,w.client_id)
            if not client or not client_allowed(actor,client): continue
            links=[]
            for link in expanded_links(db,w.task_links):
                task=db.get(models.TaskInstance,link['task_id'])
                # Retain the occurrence reservation, but never display deleted tasks.
                if task is None or task.status == "deleted": continue
                owner=db.get(models.Member,task.owner_id)
                if not visible_member(actor,owner,core): continue
                if task and actor.role=='admin' and actor.pod_id and task.status=='submitted' and task.submitted_pod_id!=actor.pod_id: continue
                links.append(dict(link,owner_id=task.owner_id,status=task.status,actual_hours=core._insights_task_seconds(task)/3600))
            if links: works.append(dict(id=w.id,name=w.name,client_id=w.client_id,planned_date=w.planned_date,due_date=w.due_date,period_start=w.period_start,period_end=w.period_end,tasks=links))
        if include_work:
            works.extend(imported_karbon_work(db, actor, core))
        # Include the latest release date for restart forms, without mutating history.
        latest=dict(db.query(models.PlannerWorkItem.schedule_id,func.max(models.PlannerWorkItem.planned_date)).filter_by(
            tenant_id=actor.tenant_id).group_by(models.PlannerWorkItem.schedule_id).all()) if schedules else {}
        return {'schedules':[dict(serialize(s),last_generated_date=latest.get(s.id)) for s in schedules],'work_items':works,'native_automations_enabled':native_automations_enabled(db,actor.tenant_id)}

    @app.post('/api/planner',status_code=201)
    def create(p:Plan,actor=Depends(core.get_current_member),db=Depends(get_db)):
        require_automation_manager(actor)
        lock_schedule_creation(db, actor)
        s=prepare_schedule(db,actor,p,core)
        db.add(s); db.commit(); return serialize(s)

    @app.post('/api/planner/bulk',status_code=201)
    def create_bulk(payload:BulkPlans,actor=Depends(core.get_current_member),db=Depends(get_db)):
        if actor.role not in ('admin','super_admin'):
            raise HTTPException(403,'Only administrators can plan work in bulk')
        if len({p.client_id for p in payload.plans}) != len(payload.plans):
            raise HTTPException(400,'Select each client once per batch')
        if sum(len(p.slots) for p in payload.plans) > 1000:
            raise HTTPException(400,'Limit each batch to 1000 task rows')
        lock_schedule_creation(db,actor)
        # Validate all plans before adding any rows; one failed client means none saved.
        schedules=[]
        for p in payload.plans:
            try:
                schedules.append(prepare_schedule(db,actor,p,core,guard_duplicates=True))
            except HTTPException as exc:
                client=db.get(models.Client,p.client_id)
                label=client.name if client_allowed(actor,client) else 'Selected client'
                db.rollback()
                raise HTTPException(exc.status_code,f'{label}: {exc.detail}') from exc
        db.add_all(schedules); db.commit()
        return {'schedules':[serialize(s) for s in schedules]}

    @app.get('/api/planner/presets')
    def list_presets(actor=Depends(core.get_current_member),db=Depends(get_db)):
        q=db.query(models.PlannerScheduleTemplate).filter_by(tenant_id=actor.tenant_id)
        if not can_manage_presets(actor): q=q.filter_by(archived=False)
        return [serialize_preset(p) for p in q.order_by(models.PlannerScheduleTemplate.name_key).all()]

    def save_preset(db,p):
        try: db.commit()
        except (IntegrityError, StaleDataError) as exc:
            db.rollback()
            raise HTTPException(409,'Schedule template name is already used or the template changed; refresh and try again') from exc
        return serialize_preset(p)

    @app.post('/api/planner/presets',status_code=201)
    def create_preset(payload:PresetInput,actor=Depends(core.get_current_member),db=Depends(get_db)):
        require_preset_manager(actor)
        name=validate_preset(db,actor,payload,core)
        p=models.PlannerScheduleTemplate(tenant_id=actor.tenant_id,creator_id=actor.id,name=name,name_key=name.casefold(),spec=payload.spec.model_dump(mode='json'))
        db.add(p)
        return save_preset(db,p)

    def managed_preset(db,actor,pid,version):
        require_preset_manager(actor)
        p=db.query(models.PlannerScheduleTemplate).filter_by(id=pid,tenant_id=actor.tenant_id).with_for_update().first()
        if not p: raise HTTPException(404,'Schedule template unavailable')
        if p.version!=version: raise HTTPException(409,'Schedule template changed; refresh and try again')
        return p

    @app.put('/api/planner/presets/{pid}')
    def edit_preset(pid:str,payload:PresetInput,version:int,actor=Depends(core.get_current_member),db=Depends(get_db)):
        p=managed_preset(db,actor,pid,version)
        if p.archived: raise HTTPException(409,'Restore the schedule template before editing')
        name=validate_preset(db,actor,payload,core)
        p.name=name; p.name_key=name.casefold(); p.spec=payload.spec.model_dump(mode='json')
        return save_preset(db,p)

    @app.patch('/api/planner/presets/{pid}')
    def archive_preset(pid:str,version:int,archived:bool,actor=Depends(core.get_current_member),db=Depends(get_db)):
        p=managed_preset(db,actor,pid,version)
        p.archived=archived
        return save_preset(db,p)

    @app.delete('/api/planner/presets/{pid}')
    def delete_preset(pid:str,version:int,actor=Depends(core.get_current_member),db=Depends(get_db)):
        p=managed_preset(db,actor,pid,version)
        if p.used:
            raise HTTPException(409,'This schedule template has been used or has unknown legacy usage. Archive it instead.')
        db.add(models.AuditEvent(tenant_id=actor.tenant_id,actor_member_id=actor.id,action='planner_preset_deleted',entity_type='PlannerScheduleTemplate',entity_id=p.id,changes={'name':p.name}))
        db.delete(p)
        try: db.commit()
        except (IntegrityError,StaleDataError) as exc:
            db.rollback(); raise HTTPException(409,'Schedule template changed; refresh and try again') from exc
        return {'deleted':True}

    def managed(db,actor,sid,version):
        require_automation_manager(actor)
        lock_schedule_creation(db,actor)
        if db.bind.dialect.name=='postgresql': db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:key))'),{'key':'planner:'+sid})
        s=db.get(models.PlannerSchedule,sid)
        if not s or not schedule_visible(db,actor,s,core) or (s.creator_id!=actor.id and actor.role not in ('admin','super_admin')): raise HTTPException(404,'Schedule unavailable')
        if s.version!=version: raise HTTPException(409,'Schedule changed; refresh and try again')
        return s

    @app.put('/api/planner/{sid}')
    def edit(sid:str,p:Plan,version:int,actor=Depends(core.get_current_member),db=Depends(get_db)):
        s=managed(db,actor,sid,version)
        if s.state in ('ended','archived'): raise HTTPException(409,'Ended or archived schedules cannot be edited')
        validate(db,actor,p,core)
        if p.start_date==s.next_date and p.frequency==s.spec['frequency']:
            p.anchor_day=s.spec.get('anchor_day') or date.fromisoformat(s.spec['start_date']).day
        else: p.anchor_day=p.start_date.day
        release_date=first_release(p,local_today(actor))
        if db.query(models.PlannerWorkItem.id).filter(models.PlannerWorkItem.schedule_id==s.id,models.PlannerWorkItem.planned_date>=release_date).first(): raise HTTPException(409,'Choose a date after the latest generated occurrence')
        s.spec=p.model_dump(mode='json',exclude={'schedule_template_id'}); s.client_id=p.client_id; s.creator_id=actor.id; s.next_date=release_date; s.error=''; db.commit(); return serialize(s)

    @app.post('/api/planner/{sid}/restart')
    def restart(sid:str,p:Plan,version:int,actor=Depends(core.get_current_member),db=Depends(get_db)):
        s=managed(db,actor,sid,version)
        require_native_enabled(db, actor.tenant_id)
        if s.state!='ended': raise HTTPException(409,'Only ended schedules can be restarted')
        if s.client_id!=p.client_id: raise HTTPException(400,'Restart must use the original client; duplicate to change client')
        validate(db,actor,p,core)
        p.anchor_day=p.start_date.day
        release_date=first_release(p,local_today(actor))
        if overlaps_history(db,actor,p,s.id,release_date):
            raise HTTPException(409,'Choose a release date after the last generated occurrence, in a new accounting period where applicable')
        ensure_no_matching_schedule(db,actor,p,release_date,exclude_id=s.id)
        s.spec=p.model_dump(mode='json',exclude={'schedule_template_id'}); s.creator_id=actor.id; s.next_date=release_date
        s.state='active'; s.error=''; db.commit(); return serialize(s)

    @app.patch('/api/planner/{sid}')
    def change(sid:str,version:int,state:Literal['active','paused','ended','archived'],actor=Depends(core.get_current_member),db=Depends(get_db)):
        s=managed(db,actor,sid,version)
        if s.state=='archived':
            if state!='ended': raise HTTPException(409,'Restore the archived schedule first')
        elif s.state=='ended':
            if state!='archived': raise HTTPException(409,'Use Restart to reopen an ended schedule')
        elif state=='archived': raise HTTPException(409,'End the schedule before archiving')
        if state=='active':
            require_native_enabled(db, actor.tenant_id)
            validate(db,actor,Plan.model_validate(s.spec),core); s.creator_id=actor.id; s.error=''
        s.state=state; db.commit(); return serialize(s)

    @app.post('/api/planner/{sid}/duplicate',status_code=201)
    def duplicate(sid:str,p:Plan,version:int,actor=Depends(core.get_current_member),db=Depends(get_db)):
        original=managed(db,actor,sid,version)
        if original.state not in ('ended','archived'):
            raise HTTPException(409,'Only ended or archived schedules can be duplicated')
        s=prepare_schedule(db,actor,p,core,guard_duplicates=True)
        db.add(s); db.commit(); return serialize(s)

    @app.delete('/api/planner/{sid}')
    def delete_schedule(sid:str,version:int,remove_unused:bool=False,actor=Depends(core.get_current_member),db=Depends(get_db)):
        if actor.role not in ('admin','super_admin'):
            raise HTTPException(403,'Only administrators can delete schedules')
        s=managed(db,actor,sid,version)
        works=db.query(models.PlannerWorkItem).filter_by(tenant_id=actor.tenant_id,schedule_id=s.id).all()
        tasks={}
        # Lock each linked task before checking its state, including any reassignment successor.
        pending=sorted({link['task_id'] for w in works for link in (w.task_links or [])})
        seen=set()
        while pending:
            tid=pending.pop(0)
            if tid in seen: continue
            seen.add(tid)
            task=db.query(models.TaskInstance).filter_by(id=tid,tenant_id=actor.tenant_id).with_for_update().populate_existing().first()
            event=db.query(models.AuditEvent).filter_by(tenant_id=actor.tenant_id,entity_type='TaskInstance',entity_id=tid,action='task_reassignment_split').first()
            if event and event.changes.get('new_task_id'):
                pending.append(event.changes['new_task_id'])
            if not task: continue
            core._require_task_in_scope(actor,task,db,owner_can_access=True)
            if not client_allowed(actor,db.get(models.Client,task.client_id)):
                raise HTTPException(403,'A generated task is outside your client scope')
            if (task.status!='todo' or task.submitted_at or task.submitted_by_id or task.pushed_to_karbon
                or has_time_history(db,task) or task.adjusted_seconds is not None or task.note
                or task.start_count is not None or task.end_count is not None
                or task.source_calendar_event_id or task.quick_meeting_request_id or task.helped_member_id
                or any(db.query(model.id).filter_by(tenant_id=actor.tenant_id,task_id=tid).first() for model in
                       (models.ClockStartEvent,models.InactivityEvent,models.HelpEvent,models.LearningRecord,models.KarbonPilotTaskMapping))):
                raise HTTPException(409,'Generated work has activity or historical records. End or archive the schedule instead; nothing was deleted.')
            tasks[tid]=task
        if tasks and not remove_unused:
            raise HTTPException(409,'Unused generated tasks exist. Confirm their removal, or end/archive the schedule to retain them.')
        # All validation is complete before mutation. FK conflicts roll everything back.
        db.add(models.AuditEvent(tenant_id=actor.tenant_id,actor_member_id=actor.id,action='planner_schedule_deleted',entity_type='PlannerSchedule',entity_id=s.id,changes={'client_id':s.client_id,'name':s.spec.get('name'),'removed_unused_tasks':len(tasks),'removed_occurrences':len(works)}))
        for task in tasks.values(): db.delete(task)
        for work in works: db.delete(work)
        db.delete(s)
        try: db.commit()
        except (IntegrityError,StaleDataError) as exc:
            db.rollback(); raise HTTPException(409,'Schedule or generated tasks changed or are referenced; nothing was deleted. Refresh and try again.') from exc
        return {'deleted':True,'removed_tasks':len(tasks)}
