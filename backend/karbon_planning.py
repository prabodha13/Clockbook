"""Planner-only Karbon import. Karbon is read-only; existing triage is unchanged."""
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import json
import re
from fastapi import Depends, HTTPException
from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError
from pydantic import BaseModel, Field
import httpx
import models
import schemas


class ImportRequest(schemas.KarbonPilotWorkLookup):
    execution_date: date | None
    expected_client_id: str = Field(min_length=1, max_length=128)
    expected_deadline: date | None
    tasks: list[schemas.TaskCreate] = Field(default_factory=list, max_length=20)
    reuse_existing: bool = False


def _require_gate(core, db, member):
    if not core._karbon_planner_preview_enabled(member, db) or not json.loads(core._karbon_pilot_availability_gate(member, db, planner=True).body).get('available'):
        raise HTTPException(403, 'Karbon work is not authorised')


def _live_work(core, db, member, key):
    """Never trust a preview, cached assignee, deadline or browser client id."""
    _require_gate(core, db, member)
    if not isinstance(key, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', key):
        raise HTTPException(422, 'Invalid Karbon work key')
    core._enforce_rate_limit(db, f'karbon-planner-plan-member:{member.tenant_id}:{member.id}', 20, 60)
    core._enforce_rate_limit(db, f'karbon-planner-plan-tenant:{member.tenant_id}', 60, 60)
    try:
        binding = core._karbon_planner_credential_binding(db)
        headers = core._karbon_headers(db)
        identity = core._karbon_pilot_dynamic_identity(db, member, headers)
        if not identity:
            raise HTTPException(403, 'Karbon identity could not be verified')
        with httpx.Client(timeout=8.0, headers=headers, follow_redirects=False) as http:
            response = http.get(f'https://api.karbonhq.com/v3/WorkItems/{key}')
            if response.status_code != 200:
                raise HTTPException(502, 'Karbon work could not be verified')
            item = response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, 'Karbon work could not be verified')
    row = core._karbon_planner_preview_row(item, identity[0])
    if not row or row['work_key'] != key:
        raise HTTPException(403, 'Work is no longer directly assigned and outstanding')
    db.refresh(member)
    user = db.get(models.User, member.user_id, populate_existing=True) if member.user_id else None
    if not user or user.status != 'active' or not user.email or not member.email or user.email.strip().casefold() != identity[0] or member.email.strip().casefold() != identity[0]:
        raise HTTPException(403, 'Karbon identity changed')
    _require_gate(core, db, member)
    if binding != core._karbon_planner_credential_binding(db):
        raise HTTPException(409, 'Karbon connection changed')
    work_type = item.get('WorkType')
    work_type = work_type.strip() if isinstance(work_type, str) and len(work_type) <= 160 else ''
    row['_verified_email'] = identity[0]
    return row, binding, work_type


def _resolve_client(core, db, member, row, binding):
    matches = db.query(models.Client).filter(models.Client.tenant_id == member.tenant_id,
        models.Client.id != core._unassigned_client_id(member.tenant_id),
        func.upper(models.Client.code) == row['client_code']).populate_existing().all() if row['client_code'] else []
    saved = None
    if row['client_identity']:
        setting = db.query(models.TenantSetting).filter_by(tenant_id=member.tenant_id, key=core._karbon_planner_link_key(binding, row['client_identity'])).populate_existing().first()
        if setting:
            saved = db.query(models.Client).filter_by(tenant_id=member.tenant_id, id=setting.value).populate_existing().first()
            if not saved or saved.id == core._unassigned_client_id(member.tenant_id):
                raise HTTPException(403, 'Saved client mapping is unavailable')
    client, _, visible = core._karbon_planner_saved_resolution(member, row, matches, saved)
    if not visible:
        raise HTTPException(403, 'Client is outside your access scope')
    if not client:
        raise HTTPException(409, 'Link the Karbon client to an authorised ClockBook client first')
    return client


def _mapped(core, db, member, key, client):
    if db.query(models.KarbonPilotTaskMapping.id).filter(models.KarbonPilotTaskMapping.tenant_id == member.tenant_id,
            models.KarbonPilotTaskMapping.work_key == key, models.KarbonPilotTaskMapping.member_id != member.id).first():
        raise HTTPException(409, 'Work has an existing mapping for another employee; review it before planning')
    mapped, histories, blocked = core._karbon_pilot_mapping_history(db, member, key, client)
    if blocked:
        raise HTTPException(409, 'Existing task mapping is unavailable or changed; review before planning')
    return mapped, histories


def _planned(db, member, key):
    return db.query(models.KarbonPlannerWork).filter_by(tenant_id=member.tenant_id, work_key=key).first()


def _destination(member, day):
    try:
        zone = ZoneInfo(member.timezone_name or 'UTC')
    except (ZoneInfoNotFoundError, ValueError):
        zone = timezone.utc
    today = datetime.now(zone).date()
    if day is not None and (day < today or day > date(2100, 12, 31)):
        raise HTTPException(400, 'Choose today or an eligible future date')
    return today


def _prepare(core, db, member, client, row, policy, payloads):
    if policy['mode'] == 'blocked':
        raise HTTPException(409, policy['reason'])
    occupied = set()
    result = []
    for p in payloads:
        if p.client_id != client.id or p.owner_id not in (None, member.id) or p.source_calendar_event_id or not p.role.strip() or not p.task_type.strip():
            raise HTTPException(400, 'Select the verified client, your own account, a role and a task type')
        if p.source_template_task_id:
            tt = db.query(models.TemplateTask).filter_by(tenant_id=member.tenant_id, id=p.source_template_task_id).first()
            if not tt or (not tt.requires_bank_account and p.bank_account_id):
                raise HTTPException(400, 'Select a valid template task and its applicable bank account')
            if policy['mode'] == 'mandatory' and tt.template_id != policy['template_id']:
                raise HTTPException(400, 'Use the mandatory template mapped to this Karbon work type')
            slot = f'template:{tt.id}:{p.bank_account_id or ""}'
        else:
            if policy['mode'] == 'mandatory':
                raise HTTPException(400, 'This work type requires its mapped template')
            if p.source_template_name or p.source_template_field or p.source_template_category or p.bank_account_id:
                raise HTTPException(400, 'Use a configured template task')
            if len(row['title']) > 240:
                raise HTTPException(400, 'Karbon work name exceeds the ClockBook task name limit; use a template')
            kind = db.query(models.TaskTypeOption).filter_by(name=p.task_type.strip()).first()
            if not kind:
                raise HTTPException(400, 'Select a valid task type')
            slot = f'custom:{kind.id}'
            p = p.model_copy(update={'name': row['title']})
        if slot in occupied or core._KARBON_PILOT_CYCLE_SEPARATOR in slot:
            raise HTTPException(409, 'Duplicate or invalid task slot')
        occupied.add(slot)
        result.append((slot, p))
    return result


def _lock(core, db, member, key):
    _require_gate(core, db, member)
    token, instance = db.info.get('session_token'), db.info.get('clockbook_instance_id')
    session = db.query(models.Session).filter_by(token=token, tenant_id=member.tenant_id, member_id=member.id).populate_existing().with_for_update().first() if token and instance else None
    if not session or session.instance_id != instance or not session.last_seen_at or not 0 <= (datetime.utcnow()-session.last_seen_at).total_seconds() <= 75:
        raise HTTPException(403, 'ClockBook session is no longer available')
    # Session first, then the existing triage mapping lock, matching the triage transaction order.
    if db.get_bind().dialect.name == 'postgresql':
        for scope in (f'karbon-planner-import:{member.tenant_id}:{key}', f'karbon-pilot:{member.tenant_id}:{member.id}:{key}', f'karbon-template-rules:{member.tenant_id}'):
            db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:scope))'), {'scope': scope})


def register(app, core):
    @app.post('/api/integrations/karbon/planner-task-context', include_in_schema=False)
    def context(payload: schemas.KarbonPilotWorkLookup, member=Depends(core.get_current_member), db=Depends(core.get_db)):
        row, binding, work_type = _live_work(core, db, member, payload.work_key)
        client = _resolve_client(core, db, member, row, binding)
        if _planned(db, member, payload.work_key):
            raise HTTPException(409, 'Work is already in Planner; use its existing tasks')
        mapped, histories = _mapped(core, db, member, payload.work_key, client)
        if histories and not any(t['status'] == 'todo' for t in mapped):
            raise HTTPException(409, 'Existing linked work has no queued tasks to plan')
        policy = core._karbon_template_policy(db, member, work_type)
        if not histories and policy['mode'] == 'blocked':
            raise HTTPException(409, policy['reason'])
        return {'title': row['title'], 'client_id': client.id, 'template_policy': policy, 'mapped_tasks': mapped,
                'reuse_existing': bool(histories), 'deadline_date': row['deadline_date'], 'start_date': row['start_date']}

    @app.post('/api/integrations/karbon/planner-import', response_model=list[schemas.TaskOut], status_code=201, include_in_schema=False)
    def import_work(payload: ImportRequest, member=Depends(core.get_current_member), db=Depends(core.get_db)):
        key = payload.work_key
        row, binding, work_type = _live_work(core, db, member, key)
        try:
            _lock(core, db, member, key)
            db.refresh(member)
            _require_gate(core, db, member)
            user = db.get(models.User, member.user_id, populate_existing=True) if member.user_id else None
            if not user or user.status != 'active' or not user.email or not member.email or user.email.strip().casefold() != row['_verified_email'] or member.email.strip().casefold() != row['_verified_email']:
                raise HTTPException(403, 'Karbon identity changed')
            if binding != core._karbon_planner_credential_binding(db):
                raise HTTPException(409, 'Karbon connection changed')
            client = _resolve_client(core, db, member, row, binding)
            if client.id != payload.expected_client_id or row["deadline_date"] != (payload.expected_deadline.isoformat() if payload.expected_deadline else None):
                raise HTTPException(409, "Karbon client or deadline changed; refresh and verify the work again")
            today = _destination(member, payload.execution_date)
            if _planned(db, member, key):
                raise HTTPException(409, 'Work is already in Planner; use its existing tasks')
            mapped, histories = _mapped(core, db, member, key, client)
            if bool(histories) != payload.reuse_existing:
                raise HTTPException(409, 'Existing work mapping changed; reload work before planning')
            if payload.reuse_existing and payload.tasks or not payload.reuse_existing and not payload.tasks:
                raise HTTPException(400, 'Select existing tasks or configure new tasks, not both')
            # Reserve the work key before creating tasks; this is atomic with task/mapping writes.
            parent = models.KarbonPlannerWork(tenant_id=member.tenant_id, work_key=key, client_id=client.id,
                name=row['title'], start_date=date.fromisoformat(row['start_date']) if row['start_date'] else None,
                due_date=date.fromisoformat(row['deadline_date']) if row['deadline_date'] else None, task_links=[])
            db.add(parent)
            db.flush()
            all_tasks, changed = [], []
            if payload.reuse_existing:
                for entry in sorted(mapped, key=lambda t: t['id']):
                    task = core._get_task_for_update(db, entry['id'])
                    core._require_task_in_scope(member, task, db)
                    if task.owner_id != member.id or task.client_id != client.id:
                        raise HTTPException(409, 'Task assignment changed')
                    all_tasks.append(task)
                    if task.status == 'todo' and not task.submitted_at and not task.submitted_by_id and not any(not s.get('end') for s in task.segments or []):
                        previous = task.execution_date
                        if previous and previous < today:
                            task.last_missed_plan_date = max(filter(None, (task.last_missed_plan_date, previous)))
                        task.execution_date = payload.execution_date
                        task.plan_for_later = payload.execution_date is None
                        db.add(models.AuditEvent(actor_member_id=member.id, action='workweek_move', entity_type='TaskInstance', entity_id=task.id,
                            changes={'old_date': previous.isoformat() if previous else None, 'new_date': payload.execution_date.isoformat() if payload.execution_date else None,
                                     'missed_plan_date': task.last_missed_plan_date.isoformat() if task.last_missed_plan_date else None}))
                        changed.append(task)
                if not changed:
                    raise HTTPException(409, 'No eligible queued tasks remain')
            else:
                policy = core._karbon_template_policy(db, member, work_type)
                for slot, p in _prepare(core, db, member, client, row, policy, payload.tasks):
                    task = core._create_task_record(p, member, db, commit=False)
                    # Preserve configured period requirements. Never infer the accounting period from a release/planned date.
                    core._validate_period_selection(task.period_type, task.period_year, task.period_number, task.period_start, task.period_end,
                        task.period_types, required=bool(task.period_required), bookkeeping='bookkeep' in ' '.join(filter(None, [task.name,task.task_type,task.source_template_name])).lower())
                    task.execution_date = payload.execution_date
                    task.plan_for_later = payload.execution_date is None
                    db.add(models.KarbonPilotTaskMapping(tenant_id=member.tenant_id, member_id=member.id, work_key=key, slot=slot, task_id=task.id, client_id=client.id))
                    all_tasks.append(task)
                    changed.append(task)
            parent.task_links = [{'task_id': t.id, 'owner_id': t.owner_id, 'name': t.name, 'hours': 0} for t in all_tasks]
            db.add(models.AuditEvent(actor_member_id=member.id, action='karbon_planner_import', entity_type='KarbonPlannerWork', entity_id=parent.id,
                changes={'task_ids': [t.id for t in changed], 'execution_date': payload.execution_date.isoformat() if payload.execution_date else None}))
            db.commit()
            for task in changed:
                db.refresh(task)
            return changed
        except (IntegrityError, StaleDataError):
            db.rollback()
            raise HTTPException(409, 'Work mapping changed; refresh before retrying')
        except Exception:
            db.rollback()
            raise


def cache_projection(item, email):
    """Only the fields consumed by the preview are persisted, never credentials or full API objects."""
    keys = ('WorkItemKey','Title','ClientName','ClientKey','ClientType','ClientUserDefinedIdentifier','PrimaryStatus','WorkType','AssigneeEmailAddress','StartDate','DeadlineDate','DueDate')
    if not isinstance(item, dict):
        return None
    assignee = item.get('AssigneeEmailAddress')
    if not isinstance(assignee, str) or assignee.strip().casefold() != email:
        return {'AssigneeEmailAddress': ''}  # Retain the mismatch count, not another person's work.
    return {key: item[key] for key in keys if key in item and (item[key] is None or isinstance(item[key], str) and len(item[key]) <= 1024)}


def read_snapshot(db, member, binding, email, now):
    row = db.query(models.KarbonPlannerSnapshot).filter_by(tenant_id=member.tenant_id, member_id=member.id).populate_existing().first()
    if not row or row.binding != binding or row.email != email or row.scope != f'{member.role}:{member.pod_id or ""}' or not row.fetched_at:
        return None
    if not 0 <= (now - row.fetched_at).total_seconds() <= 300:
        return None
    return row


def write_snapshot(db, member, binding, email, items, pages, now):
    row = db.query(models.KarbonPlannerSnapshot).filter_by(tenant_id=member.tenant_id, member_id=member.id).with_for_update().first()
    if row and row.fetched_at and row.fetched_at > now:
        return
    if not row:
        row = models.KarbonPlannerSnapshot(tenant_id=member.tenant_id, member_id=member.id)
        db.add(row)
    row.binding, row.email, row.scope = binding, email, f'{member.role}:{member.pod_id or ""}'
    row.fetched_at, row.items, row.pages = now, [cache_projection(i, email) for i in items], pages
    try:
        db.commit()
    except (IntegrityError, StaleDataError):
        db.rollback()  # A concurrent retrieval may have populated the same snapshot.
