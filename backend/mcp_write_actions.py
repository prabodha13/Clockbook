"""Employee-only preparation and execution of approved operational changes.

This adapter delegates construction, scheduling, Karbon import and validation to
ClockBook. No timers, time submissions, status changes or configuration writes.
Only the browser approval route calls execute(); the MCP service cannot call it.
"""
from collections import defaultdict
from datetime import date
from dataclasses import dataclass
import json
import re

from sqlalchemy import func, text
import models as m
import schemas
import karbon_planning as kp
import mcp_phase2_reads as reads
from mcp_phase2_contracts import clean_projection, HIDDEN
from mcp_write_contracts import (CreateProposal, PlanProposal, Ordinary, KarbonImport,
                                  Continuation, ProposalItem, PeriodSelection, TemplateSetup)


class Rejected(Exception):
    """Do not expose internal exception details or unauthorized identifiers."""


MAX_KARBON_KEYS = 3  # Bound live verification latency and upstream calls per approval.


def require(condition):
    if not condition:
        raise Rejected()


def iso(d):
    return d.isoformat() if isinstance(d, date) else None


def calendar(value):
    return date.fromisoformat(value) if value else None


def safe(value):
    value = value or ''
    require(isinstance(value, str) and '[restricted]' not in value.casefold())
    clean_projection(value)
    return value


def own_task(db, member, task_id, *, lock=False):
    require(reads.task_query(db, member).filter(m.TaskInstance.id == task_id).first() is not None)
    q = reads.scoped(db, member, m.TaskInstance).filter_by(id=task_id, owner_id=member.id).populate_existing()
    if lock:
        q = q.with_for_update()
    task = q.first()
    require(task and not reads.excluded_type(task.task_type))
    reads.client(db, member, task.client_id)
    return task


def mapped_predecessor(db, member, task_id):
    task = own_task(db, member, task_id)
    require(task.status == 'submitted' and task.submitted_at is not None)
    mapping = reads.scoped(db, member, m.KarbonPilotTaskMapping).filter_by(task_id=task.id, member_id=member.id, client_id=task.client_id).first()
    require(mapping and reads.safe_id(mapping.work_key))
    parent = reads.scoped(db, member, m.KarbonPlannerWork).filter_by(work_key=mapping.work_key, client_id=task.client_id).first()
    require(parent is not None)
    return task, mapping, parent


def move_context(db, member, payload):
    rows = reads.task_query(db, member).filter(m.TaskInstance.id.in_([x.task_id for x in payload.moves])).all()
    require(len(rows) == len(payload.moves) and all(not reads.excluded_type(r.task_type) for r in rows))
    groups, partial = reads.parent_context(db, member, rows)
    require(not partial)
    for row in rows:
        group = groups.get(row.id)
        if group:
            # Do not split a work group or expose a standalone/unverified link.
            require(group.get('group_scope_complete') and group.get('planner_work_id'))
            if group.get('work_source') == 'karbon':
                require(group.get('linked_karbon_work_id'))
    return groups


def work_keys(db, member, payload):
    keys = set()
    if isinstance(payload, CreateProposal):
        for item in payload.tasks:
            if isinstance(item, KarbonImport) or (isinstance(item, TemplateSetup) and item.karbon_work_id):
                reads.client(db, member, item.client_id)
                keys.add(item.karbon_work_id)
            elif isinstance(item, Continuation):
                _, mapping, _ = mapped_predecessor(db, member, item.previous_task_id)
                keys.add(mapping.work_key)
            else:
                reads.client(db, member, item.client_id)
    else:
        keys = {g['linked_karbon_work_id'] for g in move_context(db, member, payload).values() if g.get('linked_karbon_work_id')}
    require(len(keys) <= MAX_KARBON_KEYS)
    return keys


def read_work(db, member, keys):
    if not keys:
        return {}
    result = reads.karbon_rows(db, member)
    require(result.get('availability') == 'available')
    rows = {r['work_id']: r for r in result['items'] if r['work_id'] in keys}
    require(set(rows) == keys)
    return rows


def live_work(core, db, member, keys):
    """Use the existing browser-bound live verifier, without an internal commit.

    The approval route charges its own bounded request quota before this call.
    Revalidate local permissions under the workspace and Karbon locks afterwards.
    """
    rows, verified = {}, {}
    for key in sorted(keys):
        value = kp._live_work(core, db, member, key, rate_limit=False)
        row, binding, work_type = value
        client = kp._resolve_client(core, db, reads.employee(member), row, binding)
        reads.client(db, member, client.id)
        status = next((s for s in core._KARBON_PLANNER_ACTIVE_STATUSES if s.replace(' ', '').casefold() == row['status'].replace(' ', '').casefold()), None)
        require(status is not None)
        rows[key] = dict(work_id=key, client_id=client.id, title=safe(row['title']), work_type=safe(work_type),
                         status=status, deadline=row['deadline_date'], start_date=row['start_date'])
        verified[key] = value
    return rows, verified


def period_args(period):
    if period is None:
        return {}
    return dict(period_type=period.type, period_year=period.year, period_number=period.number,
                period_start=period.start, period_end=period.end)


def task_period(task):
    if not task.period_type:
        return None
    return PeriodSelection(type=task.period_type, year=task.period_year, number=task.period_number,
                           start=task.period_start, end=task.period_end)


def template_payload(item, name):
    return schemas.TaskCreate(client_id=item.client_id, name=name, role=item.work_role, task_type=item.task_type,
                              source_template_task_id=item.template_task_id, bank_account_id=item.bank_account_id,
                              **period_args(item.period))


def lock_query(query, lock):
    query = query.populate_existing()
    return query.with_for_update() if lock else query


def validated_draft(core, db, member, payload, *, lock=False):
    """Narrow the caller's scope, then use the existing task constructor as validator."""
    actor = reads.employee(member)
    require(payload.owner_id in (None, member.id) and not payload.source_calendar_event_id and not payload.helped_member_id)
    require(payload.role.strip() and payload.task_type.strip() and not reads.excluded_type(payload.task_type))
    safe(payload.role); safe(payload.task_type)
    c = reads.client(db, member, payload.client_id)
    if lock:
        c = lock_query(reads.client_query(db, member).filter(m.Client.id == c.id), True).first()
        require(c and reads.planner.client_allowed(actor, c))
    require(lock_query(reads.scoped(db, member, m.Role).filter_by(name=payload.role.strip()), lock).first())
    require(lock_query(reads.scoped(db, member, m.TaskTypeOption).filter_by(name=payload.task_type.strip()), lock).first())
    if payload.source_template_task_id:
        tt = lock_query(reads.scoped(db, member, m.TemplateTask).filter_by(id=payload.source_template_task_id), lock).first()
        require(tt and not reads.excluded_type(tt.task_type))
        require(lock_query(reads.scoped(db, member, m.Template).filter_by(id=tt.template_id), lock).first())
        require(bool(payload.bank_account_id) == bool(tt.requires_bank_account))
    else:
        require(not payload.bank_account_id)
    if payload.bank_account_id:
        require(lock_query(reads.scoped(db, member, m.BankAccount).filter_by(id=payload.bank_account_id, client_id=c.id), lock).first())
    draft = core._create_task_record(payload, actor, db, commit=False, persist=False)
    safe(draft.name); safe(draft.client_name); safe(draft.source_template_name); safe(draft.tracks_number_label)
    return draft


def signature(task):
    return (task.client_id, (task.name or '').strip().casefold(), (task.task_type or '').strip().casefold(),
            task.source_template_task_id, task.bank_account_id, task.period_type, task.period_year,
            task.period_number, task.period_start, task.period_end)


def check_ordinary_duplicate(db, member, draft):
    candidates = reads.scoped(db, member, m.TaskInstance).filter_by(owner_id=member.id, client_id=draft.client_id).filter(
        m.TaskInstance.status.in_(['todo','paused','running']), func.lower(func.trim(m.TaskInstance.name)) == draft.name.strip().lower()).limit(501).all()
    require(len(candidates) <= 500 and not any(signature(t) == signature(draft) for t in candidates))


def policy_for(core, db, member, work):
    p = core._karbon_template_policy(db, member, safe(work['work_type']))
    require(p['mode'] in ('unmapped','mandatory','suggested'))
    return p


def preview_item(db, member, task, operation, planned, *, work=None, policy='unmapped', previous=None, existing=False, parent_deadline=None):
    account = reads.scoped(db, member, m.BankAccount).filter_by(id=task.bank_account_id, client_id=task.client_id).first() if task.bank_account_id else None
    require(not task.bank_account_id or account is not None)
    c = reads.client(db, member, task.client_id)
    deadline = work['deadline'] if work else parent_deadline
    return ProposalItem(operation=operation, client_id=c.id, client_name=safe(c.name), name=safe(task.name),
        work_role=safe(task.role), task_type=safe(task.task_type), task_id=task.id if existing else None,
        previous_task_id=previous, karbon_work_id=work['work_id'] if work else None,
        karbon_title=safe(work['title']) if work else None, karbon_status=safe(work['status']) if work else None,
        karbon_work_type=safe(work['work_type']) if work else None, karbon_start_date=work['start_date'] if work else None,
        deadline=deadline, original_deadline=parent_deadline,
        previous_planned_date=iso(task.execution_date) if existing else None, planned_date=planned,
        template_task_id=task.source_template_task_id, template_name=safe(task.source_template_name) or None,
        template_policy=policy, bank_account_id=task.bank_account_id, bank_account_label=reads.account_label(account.name) if account else None,
        period=task_period(task), period_required_at_completion=bool(task.period_required),
        allowed_period_types=reads.core._normalise_period_types(task.period_types),
        metric_label=safe(task.tracks_number_label), requires_outstanding_confirmation=work is not None,
        after_deadline=bool(planned and any(planned > d for d in (deadline,parent_deadline) if d)))


@dataclass
class Prepared:
    items: list
    ordinary: list
    imports: list
    continuations: list
    moves: list

    def projection(self):
        return [item.model_dump(mode='json') for item in self.items]


def setup_policy(core, db, member, item, works):
    kp._destination(member, calendar(item.planned_date))
    c = reads.client(db, member, item.client_id)
    work = None
    if item.karbon_work_id:
        work = works.get(item.karbon_work_id)
        require(work and work['client_id'] == c.id and work['deadline'] == item.expected_deadline)
        require(not item.work_type or item.work_type.strip().casefold() == work['work_type'].strip().casefold())
        require(kp._planned(db, member, item.karbon_work_id) is None)
        _, histories = kp._mapped(core, db, member, item.karbon_work_id, c)
        require(not histories)
        rule = policy_for(core, db, member, work)
        name = safe(work['title'])
    else:
        rule = reads.ordinary_template_policy(db, member, work_type=item.work_type or '', task_name=item.name or '')
        name = safe(item.name)
    require(rule['mode'] in ('mandatory', 'suggested') and kp.mapped_template_ids(rule))
    return c, rule, work, name


def prepare_creation(core, db, member, payload, works, *, lock=False):
    if isinstance(payload.tasks[0], TemplateSetup):
        require(len(payload.tasks) == 1)
        item = payload.tasks[0]
        c, rule, work, name = setup_policy(core, db, member, item, works)
        deadline = work['deadline'] if work else None
        preview = ProposalItem(operation='configure', client_id=c.id, client_name=safe(c.name),
            name=name, work_role='', task_type=safe(rule['work_type']), template_policy=rule['mode'],
            planned_date=item.planned_date, karbon_work_id=work['work_id'] if work else None,
            karbon_title=name if work else None, karbon_status=safe(work['status']) if work else None,
            karbon_work_type=safe(work['work_type']) if work else None,
            karbon_start_date=work['start_date'] if work else None, deadline=deadline,
            requires_outstanding_confirmation=work is not None,
            after_deadline=bool(item.planned_date and deadline and item.planned_date > deadline))
        return Prepared([preview], [], [], [], [])

    items = [None] * len(payload.tasks)
    ordinary, imports, continuations = [], [], []
    grouped = defaultdict(list)
    signatures = set(); linked_signatures = set(); successors = set()
    # Match the mapping-settings lock already used by verified Karbon imports.
    # Ordinary task approval must not race a mandatory mapping change either.
    if lock and any(isinstance(item, Ordinary) for item in payload.tasks) and db.get_bind().dialect.name == 'postgresql':
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:scope))"),
                   {"scope": f"karbon-template-rules:{member.tenant_id}"})
    for i, item in enumerate(payload.tasks):
        kp._destination(member, calendar(item.planned_date))
        if isinstance(item, KarbonImport):
            grouped[item.karbon_work_id].append((i, item))
            continue
        if isinstance(item, Ordinary):
            rule = reads.ordinary_template_policy(db, member, work_type=item.work_type or '',
                    task_type=item.task_type, task_name=item.name or '', template_task_id=item.template_task_id)
            policy = rule['mode']
            require(policy in ('unmapped','mandatory','suggested'))
            if policy in ('mandatory','suggested'):
                if item.template_task_id:
                    template_task = lock_query(reads.scoped(db, member, m.TemplateTask).filter_by(id=item.template_task_id), lock).first()
                    require(template_task and template_task.template_id in kp.mapped_template_ids(rule))
                else:
                    require(policy != 'mandatory')
            p = template_payload(item, item.name or 'Template task')
            draft = validated_draft(core, db, member, p, lock=lock)
            sig = signature(draft)
            require(sig not in signatures)
            signatures.add(sig)
            check_ordinary_duplicate(db, member, draft)
            ordinary.append((i,p,item.planned_date))
            items[i] = preview_item(db, member, draft, 'create', item.planned_date, policy=policy)
            continue
        require(isinstance(item, Continuation))
        previous, mapping, parent = mapped_predecessor(db, member, item.previous_task_id)
        key = mapping.work_key
        work = works.get(key)
        require(work and work['client_id'] == previous.client_id)
        c = reads.client(db, member, previous.client_id)
        # Existing whole-work consistency and generation validation. Never reimport.
        parent, mappings, linked = kp.linked_tasks(core, db, reads.employee(member), key, c)
        require(parent is not None and isinstance(parent.task_links, list) and len(parent.task_links) == len(mappings))
        linked_by_id = {t.id: t for t in linked}
        previous = linked_by_id.get(item.previous_task_id)
        require(previous and previous.status == 'submitted' and previous.submitted_at is not None)
        require(previous.owner_id == member.id and not reads.excluded_type(previous.task_type) and not previous.helped_member_id and not previous.source_calendar_event_id and not previous.quick_meeting_request_id)
        _, histories = kp._mapped(core, db, member, key, c)
        logical = mapping.slot.partition(core._KARBON_PILOT_CYCLE_SEPARATOR)[0]
        history = histories.get(logical, [])
        require(history and history[-1][1].id == previous.id and history[-1][1].status == 'submitted')
        require((key, logical) not in successors and history[-1][0] < 999999999)
        successors.add((key, logical))
        policy = policy_for(core, db, member, work)
        p = schemas.TaskCreate(client_id=c.id, name=previous.name, role=previous.role, task_type=previous.task_type,
                source_template_task_id=previous.source_template_task_id, bank_account_id=previous.bank_account_id,
                **period_args(task_period(previous)))
        slots = kp._prepare(core, db, reads.employee(member), c, {'title':safe(work['title'])}, policy, [p])
        require(len(slots) == 1 and slots[0][0] == logical)
        p = slots[0][1]
        draft = validated_draft(core, db, member, p, lock=lock)
        linked_signatures.add(signature(draft))
        physical = logical + core._KARBON_PILOT_CYCLE_SEPARATOR + str(history[-1][0]+1)
        continuations.append((i,p,item.planned_date,parent,key,physical,previous.id))
        items[i] = preview_item(db, member, draft, 'continue', item.planned_date, work=work, policy=policy['mode'],
                                previous=previous.id, parent_deadline=iso(parent.due_date))
    for key, entries in sorted(grouped.items()):
        work = works.get(key)
        require(work is not None)
        c = reads.client(db, member, entries[0][1].client_id)
        planned = entries[0][1].planned_date
        expected = entries[0][1].expected_deadline
        require(work['client_id'] == c.id and work['deadline'] == expected)
        require(all(e.client_id == c.id and e.planned_date == planned and e.expected_deadline == expected for _,e in entries))
        require(kp._planned(db, member, key) is None)
        _, histories = kp._mapped(core, db, member, key, c)
        require(not histories)  # Existing work must use its own tasks / eligible continuation.
        policy = policy_for(core, db, member, work)
        pp = [template_payload(e, 'Template task' if e.template_task_id else safe(work['title'])) for _, e in entries]
        prepared = kp._prepare(core, db, reads.employee(member), c, {'title':safe(work['title'])}, policy, pp)
        for (i,e), (_,p) in zip(entries, prepared):
            draft = validated_draft(core, db, member, p, lock=lock)
            linked_signatures.add(signature(draft))
            items[i] = preview_item(db, member, draft, 'import', planned, work=work, policy=policy['mode'])
        imports.append(([i for i,_ in entries], kp.ImportRequest(work_key=key, execution_date=calendar(planned),
                        expected_client_id=c.id, expected_deadline=calendar(expected), tasks=[p for _,p in prepared], reuse_existing=False)))
    require(not signatures.intersection(linked_signatures))
    require(all(i is not None for i in items))
    return Prepared(items,ordinary,imports,continuations,[])


def prepare_plan(core, db, member, payload, works, *, lock=False):
    actor = reads.employee(member)
    groups = move_context(db, member, payload)
    by_id = {x.task_id:x for x in payload.moves}
    move_sets = defaultdict(list)
    own = {}
    for tid in sorted(by_id):
        task = own_task(db, member, tid, lock=lock)
        move = by_id[tid]
        require(task.status == 'todo' and iso(task.execution_date) == move.expected_planned_date)
        if lock:
            reads.client(db,member,task.client_id)
            require(lock_query(reads.client_query(db,member).filter(m.Client.id==task.client_id),True).first())
        own[tid] = task
        move_sets[move.new_planned_date].append(tid)
    # All queued members of the current complete group must move together, to one date.
    checked = set()
    for tid, group in groups.items():
        parent_id = group['planner_work_id']
        if parent_id in checked:
            continue
        checked.add(parent_id)
        model = m.KarbonPlannerWork if group['work_source']=='karbon' else m.PlannerWorkItem
        parent = lock_query(reads.scoped(db,member,model).filter_by(id=parent_id,client_id=own[tid].client_id),lock).first()
        require(parent and isinstance(parent.task_links,list) and 0 < len(parent.task_links) <= 2000)
        ids = [x.get('task_id') for x in parent.task_links if isinstance(x,dict)]
        require(len(ids)==len(parent.task_links)==len(set(ids)) and all(reads.safe_id(x) for x in ids))
        siblings = lock_query(reads.scoped(db,member,m.TaskInstance).filter(m.TaskInstance.id.in_(ids)).order_by(m.TaskInstance.id),lock).all()
        require(len(siblings)==len(ids) and all(t.owner_id==member.id and t.client_id==parent.client_id for t in siblings))
        require(tid in ids)  # Reassignment/ambiguous lineage requires the normal Planner UI.
        queued={t.id for t in siblings if t.status=='todo'}
        require(queued and queued <= set(by_id) and all(by_id[i].new_planned_date==by_id[tid].new_planned_date for i in queued))
        if group['work_source']=='karbon':
            work=works.get(group['linked_karbon_work_id']);require(work and work['client_id']==parent.client_id)
            p, mappings, linked=kp.linked_tasks(core,db,actor,parent.work_key,reads.client(db,member,parent.client_id))
            require(p and p.id==parent.id and {t.id for t in linked}==set(ids))
    # Use the normal Workweek validator, without writing any planned dates yet.
    moves=[]
    for dest,ids in sorted(move_sets.items(), key=lambda x:x[0] or ''):
        request=schemas.WorkweekMove(task_ids=ids,execution_date=calendar(dest),expected_owner_id=member.id)
        core._move_workweek_records(request,actor,db,commit=False,validate_only=True)
        moves.append(request)
    items=[]
    for move in payload.moves:
        g=groups.get(move.task_id,{})
        work=works.get(g.get('linked_karbon_work_id'))
        items.append(preview_item(db,member,own[move.task_id],'move',move.new_planned_date,work=work,existing=True,parent_deadline=g.get('deadline')))
    return Prepared(items,[],[],[],moves)


def build(core, db, member, payload, works, *, lock=False):
    require(db.info.get('tenant_id')==member.tenant_id)
    require(work_keys(db,member,payload)==set(works))
    if isinstance(payload,CreateProposal):
        return prepare_creation(core,db,member,payload,works,lock=lock)
    return prepare_plan(core,db,member,payload,works,lock=lock)


def execute(core,db,member,prepared,verified):
    """The caller holds approval, workspace, browser and work locks. No commit here."""
    require(not any(item.operation == 'configure' for item in prepared.items))
    actor=reads.employee(member)
    result={}
    for i,p,dest in prepared.ordinary:
        task=core._create_task_record(p,actor,db,commit=False)
        task.execution_date=calendar(dest);task.plan_for_later=dest is None
        result[i]=task
    for indexes,request in prepared.imports:
        rows=kp.import_work_records(core,request,member,db,commit=False,verified=verified[request.work_key])
        require(len(rows)==len(indexes))
        for i,t in zip(indexes,rows):result[i]=t
    for i,p,dest,parent,key,physical,previous in prepared.continuations:
        task=core._create_task_record(p,actor,db,commit=False)
        task.execution_date=calendar(dest);task.plan_for_later=dest is None
        db.add(m.KarbonPilotTaskMapping(tenant_id=member.tenant_id,member_id=member.id,work_key=key,
            slot=physical,task_id=task.id,client_id=task.client_id))
        # Assign a new JSON value. Never edit the original submitted tasks or existing links.
        parent.task_links=[*parent.task_links, {'task_id':task.id,'owner_id':task.owner_id,'name':task.name,'hours':0}]
        db.add(m.AuditEvent(tenant_id=member.tenant_id,actor_member_id=member.id,action='mcp_task_continuation',
            entity_type='TaskInstance',entity_id=task.id,changes={'source':'mcp','previous_task_id':previous,'planner_work_id':parent.id}))
        result[i]=task
    for request in prepared.moves:
        rows=core._move_workweek_records(request,actor,db,commit=False)
        for task in rows:
            i=next(i for i,item in enumerate(prepared.items) if item.task_id==task.id)
            result[i]=task
    require(set(result)==set(range(len(prepared.items))))
    db.flush()
    return [dict(task_id=result[i].id,planned_date=iso(result[i].execution_date)) for i in range(len(prepared.items))]
