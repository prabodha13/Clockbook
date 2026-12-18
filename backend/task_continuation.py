"""Atomic daily continuation of existing work, never a second copy of its time."""
from copy import deepcopy
from datetime import datetime, timedelta
import hashlib

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

import models

ACTION = "task_continued"
COPY_FIELDS = (
    "client_id", "client_name", "name", "role", "task_type", "bank_account_id",
    "bank_account_name", "tracks_number_label", "pay_period_type", "pay_period_number",
    "needs_pay_period", "period_types", "period_required", "period_type", "period_year",
    "period_number", "period_start", "period_end", "source_template_task_id",
    "source_template_name", "source_template_field", "source_template_category",
)


def destination(core, member, task, now):
    today = core._utc_naive_to_local(now, member).date()
    # A paused prior-day task is being resumed today. A normal submission is
    # scheduling the remaining work for the next working day, not starting it.
    start_today = task.status != "running" and core._has_prior_day_recorded_time(task.segments, member, now)
    day = today if start_today else today + timedelta(days=1)
    if not start_today:
        while day.weekday() >= 5:
            day += timedelta(days=1)
    return day, start_today


def _native_parents(db, task):
    # Preserve the native occurrence's due date and period, including work
    # inherited via the existing reassignment lineage. Do not generate a new occurrence.
    ids = {task.id}
    current = task.id
    while True:
        row = db.query(models.AuditEvent.entity_id).filter(
            models.AuditEvent.tenant_id == task.tenant_id,
            models.AuditEvent.entity_type == "TaskInstance",
            models.AuditEvent.action == "task_reassignment_split",
            models.AuditEvent.changes["new_task_id"].as_string() == current,
        ).first()
        if not row or row[0] in ids:
            break
        current = row[0]
        ids.add(current)
    parent_ids = [row.id for row in db.query(models.PlannerWorkItem).filter_by(
        tenant_id=task.tenant_id, client_id=task.client_id
    ).all() if any(link.get("task_id") in ids for link in row.task_links or [])]
    return db.query(models.PlannerWorkItem).filter(
        models.PlannerWorkItem.tenant_id == task.tenant_id,
        models.PlannerWorkItem.id.in_(parent_ids),
    ).order_by(models.PlannerWorkItem.id).populate_existing().with_for_update().all() if parent_ids else []


def _karbon_mapping(core, db, member, mapping, task):
    if mapping.member_id != member.id or mapping.client_id != task.client_id:
        raise HTTPException(409, "Linked Karbon work needs review before continuing")
    client = db.query(models.Client).filter_by(tenant_id=member.tenant_id, id=task.client_id).first()
    if not client or not core._karbon_pilot_dynamic_client_allowed(member, client):
        raise HTTPException(403, "This client is no longer available")
    # Reuse the established logical-slot history and its reserved generation suffix.
    _, histories, blocked = core._karbon_pilot_mapping_history(db, member, mapping.work_key, client)
    logical_slot = mapping.slot.partition(core._KARBON_PILOT_CYCLE_SEPARATOR)[0]
    history = histories.get(logical_slot, [])
    if blocked or not history or history[-1][1].id != task.id:
        raise HTTPException(409, "Linked Karbon work has changed; review the existing tasks")
    mappings = db.query(models.KarbonPilotTaskMapping).filter_by(
        tenant_id=member.tenant_id, work_key=mapping.work_key
    ).all()
    if any(m.member_id != member.id or m.client_id != task.client_id for m in mappings):
        raise HTTPException(409, "Linked Karbon work needs review before continuing")
    parent = db.query(models.KarbonPlannerWork).filter_by(
        tenant_id=member.tenant_id, work_key=mapping.work_key
    ).populate_existing().with_for_update().first()
    if parent and (parent.client_id != task.client_id or
                   {x.get("task_id") for x in parent.task_links or []} != {m.task_id for m in mappings}):
        raise HTTPException(409, "Linked Karbon work needs review before continuing")
    slot = f"{logical_slot}{core._KARBON_PILOT_CYCLE_SEPARATOR}{history[-1][0] + 1}"
    return parent, slot


def submit_and_continue(core, db, member, task_id, payload):
    # Match Karbon import/closure lock order before locking the task. No Karbon
    # API call or status transition is needed to continue its existing local task.
    mapping = db.query(models.KarbonPilotTaskMapping).filter_by(
        tenant_id=member.tenant_id, task_id=task_id
    ).first()
    if mapping and db.get_bind().dialect.name == "postgresql":
        for scope in (
            f"karbon-planner-import:{member.tenant_id}:{mapping.work_key}",
            f"karbon-pilot:{member.tenant_id}:{member.id}:{mapping.work_key}",
        ):
            db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:scope))"), {"scope": scope})
    task = core._get_task_for_update(db, task_id)
    if not task or task.tenant_id != member.tenant_id:
        raise HTTPException(404, "Task not found")
    if task.owner_id != member.id:
        raise HTTPException(403, "This task belongs to someone else")

    # The locked predecessor and immutable event are the idempotency key.
    # An ordinary Submit is not permission to create a continuation afterward.
    event = db.query(models.AuditEvent).filter_by(
        tenant_id=member.tenant_id, entity_type="TaskInstance", entity_id=task.id, action=ACTION
    ).first()
    if event:
        new = db.query(models.TaskInstance).filter_by(
            tenant_id=member.tenant_id, id=event.changes["continuation_id"], owner_id=member.id
        ).first()
        if not new:
            raise HTTPException(409, "Continuation already created; review your existing work")
        today = core._utc_naive_to_local(datetime.utcnow(), member).date()
        return {"submitted": task, "continuation": new,
                "start_today": bool(event.changes.get("start_today") and new.execution_date == today and
                                    new.status == "todo" and not new.segments)}
    if task.status not in ("todo", "paused", "running"):
        raise HTTPException(409, "This task is already submitted or no longer available")
    if (task.source_calendar_event_id or task.quick_meeting_request_id or task.helped_member_id
            or core._insights_is_support(task) or task.task_type == core.INTERNAL_MEETING_TASK_TYPE
            or core._is_learning_task_type(task.task_type)
            or core._is_learning_task_type(payload.task_type or "")):
        raise HTTPException(400, "Submit this specialised task normally")
    if db.query(models.AuditEvent.id).filter_by(tenant_id=member.tenant_id, entity_type="TaskInstance",
            entity_id=task.id, action="task_reassignment_split").first():
        raise HTTPException(409, "This task has already been handed over")
    day, start_today = destination(core, member, task, datetime.utcnow())
    native_parents = _native_parents(db, task)
    karbon_parent, slot = _karbon_mapping(core, db, member, mapping, task) if mapping else (None, None)
    if not mapping:
        # Inconsistent parent-without-mapping must not silently lose its linkage.
        for (links,) in db.query(models.KarbonPlannerWork.task_links).filter_by(
                tenant_id=member.tenant_id, client_id=task.client_id).all():
            if any(link.get("task_id") == task.id for link in links or []):
                raise HTTPException(409, "Linked Karbon work needs review before continuing")
    try:
        submitted = core._submit_task_record(task_id, payload, member, db, commit=False)
        # Copy only business definitions/snapshots. No time, metrics, note,
        # submission/export status, calendar event or historical planning metadata.
        # A unique deterministic task ID is a DB backstop even on SQLite, where
        # SELECT FOR UPDATE has no effect. A duplicate attempt rolls back with time.
        new_id = "task_" + hashlib.sha256(f"continuation:{member.tenant_id}:{task.id}".encode()).hexdigest()[:32]
        new = models.TaskInstance(id=new_id, tenant_id=member.tenant_id, owner_id=member.id,
            status="todo", segments=[], note="", execution_date=day, plan_for_later=False,
            **{field: deepcopy(getattr(submitted, field)) for field in COPY_FIELDS})
        db.add(new)
        db.flush()
        if mapping:
            db.add(models.KarbonPilotTaskMapping(
                tenant_id=member.tenant_id, member_id=member.id, work_key=mapping.work_key,
                slot=slot, task_id=new.id, client_id=mapping.client_id))
        link = {"task_id": new.id, "owner_id": member.id, "name": new.name, "hours": 0}
        for parent in native_parents + ([karbon_parent] if karbon_parent else []):
            parent.task_links = [*(parent.task_links or []), dict(link)]
        db.add(models.AuditEvent(tenant_id=member.tenant_id, actor_member_id=member.id,
            action=ACTION, entity_type="TaskInstance", entity_id=task.id,
            changes={"continuation_id": new.id, "execution_date": day.isoformat(), "start_today": start_today}))
        db.commit()
        db.refresh(submitted)
        db.refresh(new)
        core._attach_task_handover_labels(db, member, [submitted, new])
        return {"submitted": submitted, "continuation": new, "start_today": start_today}
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Continuation could not be confirmed. Refresh ClockBook before retrying.")
    except Exception:
        db.rollback()
        raise
