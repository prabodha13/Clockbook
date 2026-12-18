"""Planner import, controlled work-status changes and safe reversal. Existing triage is unchanged."""
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import json
import logging
from html import escape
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


def _charge_work_action(core, db, member):
    core._enforce_rate_limit(db, f'karbon-planner-plan-member:{member.tenant_id}:{member.id}', 20, 60)
    core._enforce_rate_limit(db, f'karbon-planner-plan-tenant:{member.tenant_id}', 60, 60)


def _live_work(core, db, member, key, *, status_action=False, rate_limit=True):
    """Never trust a preview, cached assignee, deadline or browser client id."""
    _require_gate(core, db, member)
    if not isinstance(key, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', key):
        raise HTTPException(422, 'Invalid Karbon work key')
    if rate_limit:
        _charge_work_action(core, db, member)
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
    # Completed work is accepted only for idempotent status/closure confirmation.
    completed = status_action and isinstance(item, dict) and normal_status(item.get('PrimaryStatus')) == 'Completed'
    row = core._karbon_planner_preview_row({**item, 'PrimaryStatus': 'Waiting'} if completed else item, identity[0])
    if completed and row:
        row['status'] = 'Completed'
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
    if status_action:
        row['_secondary_status'] = item.get('SecondaryStatus') if isinstance(item.get('SecondaryStatus'), str) else None
    return row, binding, work_type


def _resolve_client(core, db, member, row, binding, *, allow_unmatched=False):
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
    if not client and not allow_unmatched:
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


def mapped_template_ids(policy):
    """Authoritative allowed alternatives; legacy single mappings are preserved."""
    if policy['mode'] not in ('mandatory', 'suggested'):
        return set()
    return set(policy.get('template_ids') or ([policy['template_id']] if policy.get('template_id') else []))


def _prepare(core, db, member, client, row, policy, payloads):
    if policy['mode'] == 'blocked':
        raise HTTPException(409, policy['reason'])
    occupied = set()
    result = []
    allowed_templates = mapped_template_ids(policy)
    selected_templates = set()
    selected_custom = False
    for p in payloads:
        if p.client_id != client.id or p.owner_id not in (None, member.id) or p.source_calendar_event_id or not p.role.strip() or not p.task_type.strip():
            raise HTTPException(400, 'Select the verified client, your own account, a role and a task type')
        if p.source_template_task_id:
            tt = db.query(models.TemplateTask).filter_by(tenant_id=member.tenant_id, id=p.source_template_task_id).first()
            if not tt or (not tt.requires_bank_account and p.bank_account_id):
                raise HTTPException(400, 'Select a valid template task and its applicable bank account')
            if policy['mode'] in ('mandatory', 'suggested') and tt.template_id not in allowed_templates:
                raise HTTPException(400, 'Choose a template mapped to this Karbon work type')
            selected_templates.add(tt.template_id)
            if allowed_templates and (len(selected_templates) > 1 or selected_custom):
                raise HTTPException(400, 'Choose one mapped template for this Karbon work item')
            slot = f'template:{tt.id}:{p.bank_account_id or ""}'
        else:
            if policy['mode'] == 'mandatory':
                raise HTTPException(400, 'This work type requires a mapped template')
            selected_custom = True
            if allowed_templates and selected_templates:
                raise HTTPException(400, 'Choose one mapped template or custom work, not both')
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


def _lock(core, db, member, key, *, template_lock=True):
    _require_gate(core, db, member)
    token, instance = db.info.get('session_token'), db.info.get('clockbook_instance_id')
    session = db.query(models.Session).filter_by(token=token, tenant_id=member.tenant_id, member_id=member.id).populate_existing().with_for_update().first() if token and instance else None
    if not session or session.instance_id != instance or not session.last_seen_at or not 0 <= (datetime.utcnow()-session.last_seen_at).total_seconds() <= 75:
        raise HTTPException(403, 'ClockBook session is no longer available')
    # Session first, then the existing triage mapping lock, matching the triage transaction order.
    if db.get_bind().dialect.name == 'postgresql':
        scopes = [f'karbon-planner-import:{member.tenant_id}:{key}', f'karbon-pilot:{member.tenant_id}:{member.id}:{key}']
        if template_lock:
            scopes.append(f'karbon-template-rules:{member.tenant_id}')
        for scope in scopes:
            db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:scope))'), {'scope': scope})



STATUS_VALUES = {'planned': 'Planned', 'readytostart': 'Ready To Start', 'inprogress': 'In Progress', 'waiting': 'Waiting', 'completed': 'Completed'}


def normal_status(value):
    return STATUS_VALUES.get(value.replace(' ', '').casefold()) if isinstance(value, str) else None


# Cache only the status catalogue, scoped to the workspace and credential binding.
# A process restart causes one fresh read; no polling or schema migration.
from threading import Lock
from time import monotonic
_status_cache = {}
_status_cache_lock = Lock()

def parse_status_catalogue(data):
    groups = {}
    for group in data['WorkStatuses']:
        primary = normal_status(group.get('Name'))
        if not primary:
            continue
        groups[primary] = [(c['WorkStatusKey'], c['Name']) for c in group.get('Children', [])
                           if c.get('Type') == 'Secondary' and isinstance(c.get('WorkStatusKey'), str) and isinstance(c.get('Name'), str)]
    result = {}
    for work in data['WorkTypes']:
        available = {k.lower(): v for k,v in work['AvailableStatuses'].items()}
        primaries = {normal_status(v) for v in available['primary']}
        keys = set(available['secondary'])
        result[work['Name']] = {primary: [name for key,name in children if key in keys]
                                for primary,children in groups.items() if primary in primaries}
    return result

def status_catalogue(core, db, member, binding):
    key = (member.tenant_id, binding)
    with _status_cache_lock:
        now = monotonic()
        existing = _status_cache.get(key)
        if existing and now-existing[0] < existing[2]:
            return existing[1]
        try:
            with httpx.Client(timeout=5.0, headers=core._karbon_headers(db), follow_redirects=False) as http:
                response = http.get('https://api.karbonhq.com/v3/TenantSettings')
                response.raise_for_status()
                catalogue = parse_status_catalogue(response.json())
            ttl = 86400
        except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
            catalogue, ttl = None, 60
        # Discard previous credentials and expired entries.
        for old in list(_status_cache):
            if old[0] == key[0] or now-_status_cache[old][0] >= _status_cache[old][2]:
                _status_cache.pop(old, None)
        _status_cache[key] = (now, catalogue, ttl)
        return catalogue


# Separate catalogue: settings users do not need Planner pilot authorisation.
_WORK_TYPE_CATALOGUE_KEY = "karbon_work_type_catalogue"
_work_type_cache_lock = Lock()


def work_type_catalogue(core, db, member, binding, refresh=False):
    with _work_type_cache_lock:
        row = db.query(models.TenantSetting).filter_by(
            tenant_id=member.tenant_id, key=_WORK_TYPE_CATALOGUE_KEY
        ).populate_existing().first()
        if not refresh:
            try:
                saved = json.loads(row.value) if row else {}
                if saved.get('binding') == binding and isinstance(saved.get('names'), list) and all(isinstance(n, str) for n in saved['names']):
                    return saved['names']
            except (ValueError, TypeError, AttributeError):
                pass
            return []
        try:
            with httpx.Client(timeout=5.0, headers=core._karbon_headers(db), follow_redirects=False) as http:
                response = http.get('https://api.karbonhq.com/v3/TenantSettings')
                response.raise_for_status()
                rows = response.json()['WorkTypes']
            if not isinstance(rows, list):
                raise ValueError('Invalid catalogue')
            names = []
            for item in rows:
                name = item['Name']
                if not isinstance(name, str) or not name.strip() or len(name.strip()) > 160:
                    raise ValueError('Invalid work type')
                names.append(name.strip())
            if len({n.casefold() for n in names}) != len(names):
                raise ValueError('Ambiguous work types')
            if core._karbon_planner_credential_binding(db) != binding:
                raise HTTPException(409, 'Karbon connection changed. Reload settings.')
        except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
            raise HTTPException(502, 'Could not retrieve Karbon work types. Retry or refresh the connection.')
        names.sort(key=str.casefold)
        value = json.dumps({'binding': binding, 'names': names})
        if row is None:
            db.add(models.TenantSetting(tenant_id=member.tenant_id, key=_WORK_TYPE_CATALOGUE_KEY, value=value))
        else:
            row.value = value
        try:
            db.commit()
        except (IntegrityError, StaleDataError):
            db.rollback()
            raise HTTPException(409, 'Work types were updated concurrently. Reload settings.')
        return names


def write_allowed(core, db, member, permission):
    return (core._karbon_planner_preview_enabled(member, db) and
            core._karbon_planner_policy(core._karbon_planner_policy_row(db, member.tenant_id)).get(permission) is True)


def linked_tasks(core, db, member, key, client):
    mappings = db.query(models.KarbonPilotTaskMapping).filter_by(tenant_id=member.tenant_id, work_key=key).all()
    parent = _planned(db, member, key)
    ids = {m.task_id for m in mappings}
    if parent and (not client or parent.client_id != client.id or {x.get('task_id') for x in parent.task_links} != ids):
        raise HTTPException(409, 'Work mapping needs review')
    if any(m.member_id != member.id or not client or m.client_id != client.id for m in mappings):
        raise HTTPException(409, 'Work mapping needs review')
    tasks = []
    for task_id in sorted(ids):
        task = core._get_task_for_update(db, task_id)
        if not task or task.owner_id != member.id or task.client_id != client.id:
            raise HTTPException(409, 'Linked task is missing or reassigned')
        core._require_task_in_scope(member, task, db)
        tasks.append(task)
    return parent, mappings, tasks


def _record_completion_note(db, tenant_id, actor_id, key, headers, email, name):
    """Best effort, once per confirmed transition; never retry ambiguous POSTs."""
    outcome = 'failed_or_unconfirmed'
    try:
        payload = {'Subject': 'Work completed via ClockBook',
                   'Body': f'Marked as Completed by {escape(name)} through ClockBook.',
                   'AuthorEmailAddress': email,
                   'Timelines': [{'EntityType': 'WorkItem', 'EntityKey': key}]}
        with httpx.Client(timeout=8.0, headers=headers, follow_redirects=False) as http:
            response = http.post('https://api.karbonhq.com/v3/Notes', json=payload)
        if response.status_code in (200, 201, 204):
            outcome = 'created'
    except Exception:
        # No exception details or response bodies: these may contain credentials/client data.
        logging.getLogger(__name__).warning('Karbon completion note request failed or unconfirmed')
    try:
        db.add(models.AuditEvent(tenant_id=tenant_id, actor_member_id=actor_id,
            action='karbon_completion_note', entity_type='KarbonWorkItem', entity_id=key,
            changes={'outcome': outcome}))
        db.commit()
    except Exception:
        db.rollback()
        logging.getLogger(__name__).warning('Karbon completion note audit could not be saved')
    return outcome


def change_status(core, db, member, key, target, permission, expected=None, task_id=None, secondary=None, expected_secondary=None, check_secondary=False):
    if not write_allowed(core, db, member, permission):
        raise HTTPException(403, 'Karbon status changes are disabled')
    target = normal_status(target)
    if not target:
        raise HTTPException(422, 'Invalid Karbon status')
    if not isinstance(key, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', key):
        raise HTTPException(422, 'Invalid Karbon work key')
    _charge_work_action(core, db, member)
    _lock(core, db, member, key, template_lock=False)
    row, binding, work_type = _live_work(core, db, member, key, status_action=True, rate_limit=False)
    if not write_allowed(core, db, member, permission) or binding != core._karbon_planner_credential_binding(db):
        raise HTTPException(403, 'Karbon permissions or connection changed')
    client = _resolve_client(core, db, member, row, binding, allow_unmatched=True)
    previous = normal_status(row['status'])
    old_secondary = row.get('_secondary_status')
    if check_secondary and (normal_status(expected) != previous or (expected_secondary or None) != (old_secondary or None)):
        raise HTTPException(409, 'Karbon secondary status changed; sync again')
    if secondary is not None:
        catalogue = status_catalogue(core, db, member, binding)
        if not catalogue or secondary not in catalogue.get(work_type, {}).get(target, []):
            raise HTTPException(422, 'Secondary status is not configured for this work type')
    if previous == 'Completed' and target != 'Completed':
        raise HTTPException(409, 'Completed work cannot be reopened from ClockBook')
    if expected is not None and normal_status(expected) != previous and previous != target:
        raise HTTPException(409, 'Karbon status changed; sync again')
    parent, mappings, tasks = linked_tasks(core, db, member, key, client)
    if task_id and (task_id not in {t.id for t in tasks} or target != 'Completed'):
        raise HTTPException(409, 'Task is not eligible for closure')
    if target == 'Completed' and tasks and db.query(models.AuditEvent.id).filter(
        models.AuditEvent.tenant_id == member.tenant_id, models.AuditEvent.entity_type == 'TaskInstance',
        models.AuditEvent.entity_id.in_([t.id for t in tasks]), models.AuditEvent.action == 'task_reassignment_split').first():
        raise HTTPException(409, 'Review reassigned tasks in Karbon before closing this work')
    if target == 'Completed' and any(t.status != 'submitted' or not t.submitted_at or any(not x.get('end') for x in t.segments or []) for t in tasks):
        raise HTTPException(409, 'Submit every linked task before closing this Karbon work item')
    if previous == target and (secondary == old_secondary or (secondary is None and not check_secondary)):
        db.query(models.KarbonPlannerSnapshot).filter_by(tenant_id=member.tenant_id, member_id=member.id).delete(synchronize_session=False)
        db.commit()
        return {'status': target, **({'secondary_status': old_secondary} if check_secondary else {})}
    # A primary-only PATCH clears secondary status. UI explicitly confirms this effect.
    audit = {'previous': previous, 'new': target, 'previous_secondary': old_secondary, **({'new_secondary': secondary} if check_secondary or secondary is not None else {})}
    try:
        with httpx.Client(timeout=8.0, headers=core._karbon_headers(db), follow_redirects=False) as http:
            response = http.patch(f'https://api.karbonhq.com/v3/WorkItems/{key}', json={'PrimaryStatus': target, **({'SecondaryStatus': secondary} if secondary is not None else {})})
        if response.status_code not in (200, 204):
            raise HTTPException(409 if response.status_code == 409 else 502, 'Karbon did not confirm the change; sync before retrying')
        if response.status_code == 200:
            try:
                body = response.json()
            except ValueError:
                body = None
            if isinstance(body, dict) and body.get('PrimaryStatus') and normal_status(body['PrimaryStatus']) != target:
                raise HTTPException(502, 'Karbon returned a different status; sync before retrying')
    except httpx.HTTPError:
        raise HTTPException(502, 'Karbon change could not be confirmed; sync before retrying')
    # A successful HTTP response alone is not sufficient to claim the new status.
    try:
        with httpx.Client(timeout=8.0, headers=core._karbon_headers(db), follow_redirects=False) as http:
            verified = http.get(f'https://api.karbonhq.com/v3/WorkItems/{key}')
            actual = verified.json() if verified.status_code == 200 else None
        if not isinstance(actual, dict) or actual.get('WorkItemKey') != key or normal_status(actual.get('PrimaryStatus')) != target or (actual.get('SecondaryStatus') or None) != secondary:
            raise HTTPException(502, 'Karbon update not verified; sync before retrying')
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, 'Karbon update not verified; sync before retrying')
    db.add(models.AuditEvent(tenant_id=member.tenant_id, actor_member_id=member.id, action='karbon_status_change', entity_type='KarbonWorkItem', entity_id=key, changes=audit))
    # Invalidate the actor snapshot, preventing a later cached read from restoring the old status.
    db.query(models.KarbonPlannerSnapshot).filter_by(tenant_id=member.tenant_id, member_id=member.id).delete(synchronize_session=False)
    note_args = None
    if target == 'Completed' and previous != 'Completed':
        try:
            if write_allowed(core, db, member, 'record_completion_notes') and binding == core._karbon_planner_credential_binding(db):
                note_args = (member.tenant_id, member.id, key, core._karbon_headers(db), row['_verified_email'], member.name or row['_verified_email'])
        except Exception:
            logging.getLogger(__name__).warning('Karbon completion note preparation failed')
    db.commit()
    # The status audit and completion are durable before the optional note is attempted.
    if note_args:
        outcome = _record_completion_note(db, *note_args)
        return {'status': target, **({'secondary_status': actual.get('SecondaryStatus')} if check_secondary else {}), 'completion_note': outcome}
    return {'status': target, **({'secondary_status': actual.get('SecondaryStatus')} if check_secondary else {})}

def register(app, core):
    @app.post('/api/integrations/karbon/work-status', include_in_schema=False)
    def update_status(payload: dict, member=Depends(core.get_current_member), db=Depends(core.get_db)):
        if payload.get('secondary_status') is not None and (not isinstance(payload['secondary_status'], str) or not payload['secondary_status'] or len(payload['secondary_status']) > 256 or 'expected_secondary' not in payload):
            raise HTTPException(422, 'Invalid secondary status selection')
        if (payload.get('secondary_status') is None and payload.get('confirm_clear_secondary') is not True) or not normal_status(payload.get('expected_status')):
            raise HTTPException(422, 'Confirm the status change and secondary status reset')
        return change_status(core, db, member, payload.get('work_key'), payload.get('status'), 'allow_status_changes', payload.get('expected_status'), secondary=payload.get('secondary_status'), expected_secondary=payload.get('expected_secondary'), check_secondary='expected_secondary' in payload)

    @app.get('/api/integrations/karbon/task-close/{task_id}', include_in_schema=False)
    def close_capability(task_id: str, member=Depends(core.get_current_member), db=Depends(core.get_db)):
        if not write_allowed(core, db, member, 'allow_submit_close'):
            return {'available': False}
        mapping = db.query(models.KarbonPilotTaskMapping).filter_by(tenant_id=member.tenant_id, member_id=member.id, task_id=task_id).first()
        if not mapping:
            return {'available': False}
        client = db.query(models.Client).filter_by(tenant_id=member.tenant_id, id=mapping.client_id).first()
        if not client or not core._karbon_pilot_dynamic_client_allowed(member, client):
            return {'available': False}
        try:
            _, _, tasks = linked_tasks(core, db, member, mapping.work_key, client)
        except HTTPException:
            return {'available': False}
        return {'available': any(t.id == task_id for t in tasks) and all(t.id == task_id or t.status == 'submitted' and t.submitted_at for t in tasks)}

    @app.post('/api/integrations/karbon/task-close/{task_id}', include_in_schema=False)
    def close_task(task_id: str, payload: dict, member=Depends(core.get_current_member), db=Depends(core.get_db)):
        if payload.get('confirm_clear_secondary') is not True or not write_allowed(core, db, member, 'allow_submit_close'):
            raise HTTPException(403, 'Karbon closure is not authorised')
        mapping = db.query(models.KarbonPilotTaskMapping).filter_by(tenant_id=member.tenant_id, member_id=member.id, task_id=task_id).first()
        if not mapping:
            raise HTTPException(404, 'Linked work not found')
        return change_status(core, db, member, mapping.work_key, 'Completed', 'allow_submit_close', task_id=task_id)


    @app.post('/api/integrations/karbon/planner-return', include_in_schema=False)
    def return_work(payload: schemas.KarbonPilotWorkLookup, member=Depends(core.get_current_member), db=Depends(core.get_db)):
        key = payload.work_key
        if not isinstance(key, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', key):
            raise HTTPException(422, 'Invalid Karbon work key')
        _charge_work_action(core, db, member)
        _lock(core, db, member, key, template_lock=False)
        row, binding, _ = _live_work(core, db, member, key, rate_limit=False)
        client = _resolve_client(core, db, member, row, binding)
        parent, mappings, tasks = linked_tasks(core, db, member, key, client)
        if not parent or not tasks:
            raise HTTPException(409, 'No imported Planner work to return')
        # Existing triage tasks were never owned by the import transaction. Do not delete them.
        if any(not t.created_at or t.created_at < parent.created_at for t in tasks) or any(not m.created_at or m.created_at < parent.created_at for m in mappings):
            raise HTTPException(409, 'Work reused existing tasks; return is unavailable to protect their history')
        ids = [t.id for t in tasks]
        for task in tasks:
            if (task.status != 'todo' or task.submitted_at or task.submitted_by_id or task.pushed_to_karbon
                or task.start_count is not None or task.end_count is not None or task.last_missed_plan_date
                or task.helped_member_id or task.source_calendar_event_id or task.quick_meeting_request_id
                or task.note or core.planner.has_time_history(db, task)):
                raise HTTPException(409, 'Only completely unstarted imported work can be returned')
        for model in (models.ClockStartEvent, models.HelpEvent, models.LearningRecord, models.InactivityEvent):
            if db.query(model.id).filter(model.tenant_id == member.tenant_id, model.task_id.in_(ids)).first():
                raise HTTPException(409, 'Work has linked activity history and cannot be returned')
        # A split handover may have left the original unchanged; preserve both records.
        if db.query(models.AuditEvent.id).filter(models.AuditEvent.tenant_id == member.tenant_id,
            models.AuditEvent.entity_type == 'TaskInstance', models.AuditEvent.entity_id.in_(ids),
            models.AuditEvent.action == 'task_reassignment_split').first():
            raise HTTPException(409, 'Work has reassignment history and cannot be returned')
        # Preserve prior timer transitions even if operational clock-start diagnostics were pruned.
        audits = db.query(models.AuditEvent.changes).filter(models.AuditEvent.tenant_id == member.tenant_id,
            models.AuditEvent.entity_type == 'TaskInstance', models.AuditEvent.entity_id.in_(ids),
            models.AuditEvent.action == 'update').all()
        for (changes,) in audits:
            status_change = changes.get('status', {}) if isinstance(changes, dict) else {}
            if isinstance(status_change, dict) and any(status_change.get(k) in ('running', 'paused', 'submitted') for k in ('before', 'after')):
                raise HTTPException(409, 'Work has prior time-tracking history and cannot be returned')
        for task in tasks:
            db.delete(task)
        for mapping in mappings:
            db.delete(mapping)
        db.delete(parent)
        db.add(models.AuditEvent(tenant_id=member.tenant_id, actor_member_id=member.id, action='karbon_planner_return', entity_type='KarbonWorkItem', entity_id=key, changes={'task_ids': ids}))
        try:
            db.commit()
        except (IntegrityError, StaleDataError):
            db.rollback()
            raise HTTPException(409, 'Work is referenced by another record and cannot be returned')
        return {'returned_task_ids': ids}

    @app.post('/api/integrations/karbon/work-close-retry', include_in_schema=False)
    def retry_close(payload: dict, member=Depends(core.get_current_member), db=Depends(core.get_db)):
        key = payload.get('work_key')
        if payload.get('confirm_clear_secondary') is not True or not write_allowed(core, db, member, 'allow_submit_close'):
            raise HTTPException(403, 'Karbon closure is not authorised')
        mapping = db.query(models.KarbonPilotTaskMapping).filter_by(tenant_id=member.tenant_id, member_id=member.id, work_key=key).first()
        if not mapping:
            raise HTTPException(404, 'Linked work not found')
        return change_status(core, db, member, key, 'Completed', 'allow_submit_close', task_id=mapping.task_id)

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
        return import_work_records(core, payload, member, db)


def import_work_records(core, payload, member, db, *, commit=True, verified=None):
    key = payload.work_key
    row, binding, work_type = verified if verified is not None else _live_work(core, db, member, key)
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
                    if previous != payload.execution_date or payload.execution_date is None:
                        task.planned_start_minute = None
                        task.planned_reminder_enabled = False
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
                # Period is optional at planning; completion still enforces the stored requirement.
                # Validate any supplied period without inferring it from the planned date.
                core._validate_period_selection(task.period_type, task.period_year, task.period_number, task.period_start, task.period_end,
                    task.period_types, required=False, bookkeeping='bookkeep' in ' '.join(filter(None, [task.name,task.task_type,task.source_template_name])).lower())
                task.execution_date = payload.execution_date
                task.plan_for_later = payload.execution_date is None
                db.add(models.KarbonPilotTaskMapping(tenant_id=member.tenant_id, member_id=member.id, work_key=key, slot=slot, task_id=task.id, client_id=client.id))
                all_tasks.append(task)
                changed.append(task)
        parent.task_links = [{'task_id': t.id, 'owner_id': t.owner_id, 'name': t.name, 'hours': 0} for t in all_tasks]
        db.add(models.AuditEvent(actor_member_id=member.id, action='karbon_planner_import', entity_type='KarbonPlannerWork', entity_id=parent.id,
            changes={'task_ids': [t.id for t in changed], 'execution_date': payload.execution_date.isoformat() if payload.execution_date else None}))
        if commit:
            db.commit()
            for task in changed:
                db.refresh(task)
        else:
            db.flush()
        return changed
    except (IntegrityError, StaleDataError):
        db.rollback()
        raise HTTPException(409, 'Work mapping changed; refresh before retrying')
    except Exception:
        db.rollback()
        raise


def cache_projection(item, email):
    """Only the fields consumed by the preview are persisted, never credentials or full API objects."""
    keys = ('WorkItemKey','Title','ClientName','ClientKey','ClientType','ClientUserDefinedIdentifier','PrimaryStatus','SecondaryStatus','WorkType','AssigneeEmailAddress','StartDate','DeadlineDate','DueDate')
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
