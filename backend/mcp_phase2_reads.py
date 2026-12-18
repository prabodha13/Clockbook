"""Employee-scoped read adapter, loaded only by the separate identity service.

Reuse existing policy, matching, period and Karbon fetch helpers. Do not call route
handlers that assume browser sessions or return administrative projections. No
operational changes, persistent cache writes, task writes, or background work are performed.
"""
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from collections import OrderedDict
import threading
import json
import re

import httpx
from fastapi import HTTPException
from sqlalchemy import func, or_
import models as m
import planner
import karbon_planning
import main as core  # import helpers only; never run core.app or its lifespan
from mcp_phase2_contracts import CONTRACTS, display, HIDDEN, TASK_CLASSIFICATION_GUIDANCE


class Unavailable(Exception):
    """A missing or out-of-scope record is deliberately indistinguishable."""


# This is a narrower employee-only projection, never an elevation of the real member.
def employee(member):
    return SimpleNamespace(id=member.id, tenant_id=member.tenant_id, user_id=member.user_id,
                           pod_id=member.pod_id, role='member', timezone_name=member.timezone_name)


def scoped(db, member, model):
    return db.query(model).filter(model.tenant_id == member.tenant_id)


def client_query(db, member):
    return scoped(db, member, m.Client).filter(
        or_(m.Client.pod_id.is_(None), m.Client.pod_id == member.pod_id),
        m.Client.id != core._unassigned_client_id(member.tenant_id))


def client(db, member, identifier):
    row = client_query(db, member).filter(m.Client.id == identifier).first()
    if not row or not planner.client_allowed(employee(member), row):
        raise Unavailable()
    return row


def safe_id(value):
    return isinstance(value, str) and bool(re.fullmatch(r'[A-Za-z0-9_:\-]{1,128}', value)) and not HIDDEN.search(value)


def day(value):
    return value.isoformat() if isinstance(value, date) else None


def page(query, p):
    rows = query.offset(p.offset).limit(p.limit+1).all()
    more = len(rows)>p.limit
    nxt = p.offset+p.limit if more and p.offset+p.limit<=5000 else None
    return rows[:p.limit], nxt, more and nxt is None


def list_page(rows, p):
    more = len(rows)>p.offset+p.limit
    nxt = p.offset+p.limit if more and p.offset+p.limit<=5000 else None
    return rows[p.offset:p.offset+p.limit], nxt, more and nxt is None


def clients(db, member, p):
    q = client_query(db, member)
    if p.query:
        q = q.filter(or_(m.Client.name.icontains(p.query, autoescape=True), m.Client.code.icontains(p.query, autoescape=True)))
    rows, nxt, partial = page(q.order_by(m.Client.name, m.Client.id), p)
    items = [dict(client_id=r.id, name=display(r.name), code=display(r.code)) for r in rows if safe_id(r.id)]
    return dict(items=items,next_offset=nxt,partial=partial or len(items)!=len(rows))


def excluded_type(name):
    # Work involving other employees, meetings and learning is outside this release.
    key = (name or '').strip().casefold()
    return key in {core.BUILTIN_HELPING_TASK_TYPE.casefold(),core.LEGACY_BUILTIN_HELPING_TASK_TYPE.casefold(),
                   core.BUILTIN_LEARNING_TASK_TYPE.casefold(),core.INTERNAL_MEETING_TASK_TYPE.casefold()} or bool(HIDDEN.search(key))


def template_task(row):
    return dict(template_task_id=row.id,name=display(row.name),work_role=display(row.role),task_type=display(row.task_type),
                bank_account_required=bool(row.requires_bank_account),metric_label=display(row.tracks_number_label),
                allowed_period_types=core._normalise_period_types(row.period_types),period_required_at_completion=bool(row.period_required))


def templates(db, member, p):
    client(db,member,p.client_id)
    q=scoped(db,member,m.Template)
    if p.query: q=q.filter(m.Template.name.icontains(p.query,autoescape=True))
    if p.template_id: q=q.filter(m.Template.id==p.template_id)
    rows,nxt,partial=page(q.order_by(m.Template.name,m.Template.id),p)
    items=[]
    for r in rows:
        if not safe_id(r.id):
            partial=True;continue
        # Bound nested output; no ORM relationship objects or template metadata.
        tasks=scoped(db,member,m.TemplateTask).filter_by(template_id=r.id).order_by(m.TemplateTask.position,m.TemplateTask.id).limit(101).all()
        projected=[template_task(t) for t in tasks[:100] if safe_id(t.id) and not excluded_type(t.task_type)]
        items.append(dict(template_id=r.id,name=display(r.name),tasks=projected,tasks_partial=len(tasks)>100))
    return dict(items=items,next_offset=nxt,partial=partial)


def account_label(value):
    text=display(value)
    # A display label can itself contain a bank number. Withhold suspicious labels
    # rather than expose raw account identifiers; the employee can use ClockBook.
    if re.search(r'\b[A-Z]{2}\s*\d{2}\s*[A-Z0-9]{4}',text,re.I) or len(re.sub(r'\D','',text))>=4 or '@' in text:
        return 'Bank account (label withheld)'
    return text


def accounts(db,member,p):
    client(db,member,p.client_id)
    q=scoped(db,member,m.BankAccount).filter_by(client_id=p.client_id).order_by(m.BankAccount.name,m.BankAccount.id)
    rows,nxt,partial=page(q,p)
    items=[dict(account_id=r.id,label=account_label(r.name)) for r in rows if safe_id(r.id)]
    return dict(items=items,next_offset=nxt,partial=partial or len(items)!=len(rows))


def task_query(db,member):
    t=m.TaskInstance
    # Select only operational columns. Do not load timer segments, counts, notes,
    # submitted timestamps, employee IDs of colleagues, monitoring, or raw ORM rows.
    q=db.query(t.id,t.client_id,m.Client.name.label('client_name'),t.name,t.task_type,t.status,
               t.execution_date,t.last_missed_plan_date,t.source_template_task_id,t.period_required,t.tracks_number_label)
    return q.join(m.Client,(m.Client.id==t.client_id)&(m.Client.tenant_id==t.tenant_id)).filter(
        t.tenant_id==member.tenant_id,t.owner_id==member.id,
        or_(m.Client.pod_id.is_(None),m.Client.pod_id==member.pod_id),
        m.Client.id!=core._unassigned_client_id(member.tenant_id),
        t.status.in_(('todo','paused','running','submitted')),
        t.helped_member_id.is_(None),t.source_calendar_event_id.is_(None),t.quick_meeting_request_id.is_(None),
        ~func.lower(func.trim(func.coalesce(t.task_type,''))).in_(tuple(x.casefold() for x in (
            core.BUILTIN_HELPING_TASK_TYPE,core.LEGACY_BUILTIN_HELPING_TASK_TYPE,core.BUILTIN_LEARNING_TASK_TYPE,core.INTERNAL_MEETING_TASK_TYPE))))


def parent_context(db,member,rows):
    """Only use same-client parent associations of the selected own tasks.

    Follow bounded reverse reassignment lineage using existing audit relationships;
    never return audit events, owner IDs, or sibling tasks. Ambiguous parents fail
    closed. A grouped work key is disclosed only for the member's complete own group.
    """
    if not rows:return {},False
    ids={r.id:r for r in rows}; ancestors={i:{i} for i in ids}; frontier=dict((i,i) for i in ids)
    partial=False
    for _ in range(20):
        if not frontier:break
        events=scoped(db,member,m.AuditEvent).filter(m.AuditEvent.entity_type=='TaskInstance',
            m.AuditEvent.action=='task_reassignment_split',m.AuditEvent.changes['new_task_id'].as_string().in_(list(frontier))).limit(501).all()
        if len(events)>500:partial=True;break
        nxt={}
        for event in events:
            changes=event.changes
            if not isinstance(changes,dict):continue
            root=frontier.get(changes.get('new_task_id'))
            if root and safe_id(event.entity_id) and event.entity_id not in ancestors[root]:
                ancestors[root].add(event.entity_id);nxt[event.entity_id]=root
        frontier=nxt
    else:
        if frontier:partial=True
    by_ancestor={}
    for task_id, values in ancestors.items():
        for v in values:by_ancestor.setdefault(v,set()).add(task_id)
    candidates={}
    for model,source in ((m.PlannerWorkItem,'planner'),(m.KarbonPlannerWork,'karbon')):
        q=scoped(db,member,model).filter(model.client_id.in_({r.client_id for r in rows})).order_by(model.id)
        for i,parent in enumerate(q.limit(5001).yield_per(100)):
            if i>=5000:partial=True;break
            if not safe_id(parent.id) or not isinstance(parent.task_links,list):continue
            link_ids={link.get('task_id') for link in parent.task_links if isinstance(link,dict) and safe_id(link.get('task_id'))}
            matched=set().union(*(by_ancestor.get(t,set()) for t in link_ids)) if link_ids else set()
            if not matched:continue
            # Re-check actual ownership, not stale JSON owner labels. Only complete
            # current groups may reveal an external work key or claim completeness.
            own_ids={tid for (tid,) in scoped(db,member,m.TaskInstance).with_entities(m.TaskInstance.id).filter(
                m.TaskInstance.id.in_(link_ids),m.TaskInstance.owner_id==member.id,m.TaskInstance.client_id==parent.client_id,
                m.TaskInstance.status!='deleted').all()}
            complete=bool(link_ids and len(link_ids)==len(parent.task_links) and own_ids==link_ids)
            key=None
            if source=='karbon' and complete and safe_id(parent.work_key) and core._karbon_planner_preview_enabled(member,db):
                mapped={tid for (tid,) in scoped(db,member,m.KarbonPilotTaskMapping).with_entities(m.KarbonPilotTaskMapping.task_id).filter_by(
                    member_id=member.id,work_key=parent.work_key,client_id=parent.client_id).all()}
                if mapped==link_ids:key=parent.work_key
                else:complete=False
            elif source=='karbon':complete=False
            for tid in matched:
                if ids[tid].client_id==parent.client_id:
                    candidates.setdefault(tid,[]).append(dict(planner_work_id=parent.id,deadline=day(parent.due_date),
                        work_source=source,linked_karbon_work_id=key,group_scope_complete=complete))
    result={tid:ps[0] for tid,ps in candidates.items() if len(ps)==1}
    if any(len(ps)!=1 for ps in candidates.values()):partial=True
    # Recognise a standalone Karbon Check link without exposing a group key from
    # another person's Planner work. Exact current assignment is checked in context.
    maps=scoped(db,member,m.KarbonPilotTaskMapping).filter(m.KarbonPilotTaskMapping.member_id==member.id,
        m.KarbonPilotTaskMapping.task_id.in_(ids)).all()
    for mapping in maps:
        if mapping.client_id!=ids[mapping.task_id].client_id or mapping.task_id in candidates:continue
        if safe_id(mapping.work_key):
            result[mapping.task_id]=dict(work_source='karbon',linked_karbon_work_id=None,group_scope_complete=False)
    if partial:
        for item in result.values():
            item['group_scope_complete']=False;item['linked_karbon_work_id']=None
    return result,partial


def task_items(db,member,rows):
    groups,partial=parent_context(db,member,rows)
    today=planner.local_today(member).isoformat()
    output=[]
    for r in rows:
        if not safe_id(r.id) or not safe_id(r.client_id) or excluded_type(r.task_type):
            partial=True;continue
        g=groups.get(r.id,{})
        missed=max((d for d in (day(r.execution_date),day(r.last_missed_plan_date)) if d and d<today),default=None)
        due=g.get('deadline')
        output.append(dict(task_id=r.id,client_id=r.client_id,client_name=display(r.client_name),name=display(r.name),
            task_type=display(r.task_type),state={'todo':'queued','submitted':'submitted'}.get(r.status,'unfinished'),
            planned_date=day(r.execution_date),deadline=due,missed_plan_date=missed,overdue=bool(due and due<today and r.status!='submitted'),
            template_task_id=r.source_template_task_id if safe_id(r.source_template_task_id) else None,
            planner_work_id=g.get('planner_work_id'),linked_karbon_work_id=g.get('linked_karbon_work_id'),
            work_source=g.get('work_source','ordinary'),group_scope_complete=g.get('group_scope_complete',False),
            period_required_at_completion=bool(r.period_required),metric_required=bool(r.tracks_number_label)))
    return output,partial


def tasks(db,member,p):
    q=task_query(db,member);t=m.TaskInstance
    if p.client_id:client(db,member,p.client_id);q=q.filter(t.client_id==p.client_id)
    if p.task_id:q=q.filter(t.id==p.task_id)
    if p.query:q=q.filter(t.name.icontains(p.query,autoescape=True))
    if p.state:q=q.filter(t.status.in_({'queued':['todo'],'unfinished':['paused','running'],'submitted':['submitted']}[p.state]))
    rows,nxt,partial=page(q.order_by(t.id),p)
    items,incomplete=task_items(db,member,rows)
    return dict(items=items,next_offset=nxt,partial=partial or incomplete)


def plan(db,member,p):
    today=planner.local_today(member)
    start=date.fromisoformat(p.start_date) if p.start_date else today-timedelta(days=today.weekday())
    end=date.fromisoformat(p.end_date) if p.end_date else start+timedelta(days=6)
    t=m.TaskInstance;q=task_query(db,member).filter(t.status=='todo',or_(t.execution_date.is_(None),t.execution_date<today,t.execution_date.between(start,end)))
    if p.client_id:client(db,member,p.client_id);q=q.filter(t.client_id==p.client_id)
    rows,nxt,partial=page(q.order_by(t.execution_date.asc().nullsfirst(),t.id),p)
    items,incomplete=task_items(db,member,rows)
    result=dict(start_date=start.isoformat(),end_date=end.isoformat(),today=today.isoformat(),planned=[],available=[],missed=[],next_offset=nxt,partial=partial or incomplete)
    for item in items:
        d=item['planned_date'];result['available' if not d else 'missed' if d<result['today'] else 'planned'].append(item)
    return result


# Short-lived, process-local read cache for pagination without extra Karbon
# calls. Separate from ClockBook's persisted snapshots; no polling or DB writes.
_READ_CACHE = OrderedDict()
_CACHE_LOCK = threading.Lock()
_CACHE_TTL_SECONDS = 60
_CACHE_MAX_ENTRIES = 12
_CACHE_MAX_ENTRY_BYTES = 2 * 1024 * 1024


def cache_key(member,binding,email):
    return (member.tenant_id,member.id,member.user_id,member.pod_id,member.role,binding,email)


def recent_read(key,now):
    with _CACHE_LOCK:
        for k,entry in list(_READ_CACHE.items()):
            if not 0 <= (now-entry[0]).total_seconds() <= _CACHE_TTL_SECONDS:
                _READ_CACHE.pop(k,None)
        hit=_READ_CACHE.get(key)
        if hit:_READ_CACHE.move_to_end(key)
    if hit:return json.loads(hit[2]),hit[0],hit[1]
    return None


def remember_read(key,items,fetched,partial,email):
    # Store only the existing snapshot projection (no arbitrary response fields).
    raw=json.dumps([karbon_planning.cache_projection(i,email) for i in items],separators=(',',':')).encode()
    if len(raw)>_CACHE_MAX_ENTRY_BYTES:return
    with _CACHE_LOCK:
        _READ_CACHE[key]=(fetched,bool(partial),raw)
        _READ_CACHE.move_to_end(key)
        while len(_READ_CACHE)>_CACHE_MAX_ENTRIES:_READ_CACHE.popitem(last=False)


def karbon_unavailable():
    return dict(availability='unavailable',source='none',fetched_at=None,items=[],partial=True,next_offset=None)


def karbon_rows(db,member):
    """Reuse Karbon gate, credential binding, direct identity, pagination, and
    client-matching logic without invoking the browser-bound preview route.
    A recent existing snapshot may be read, but is never written here.
    """
    try:
        if not core._karbon_planner_preview_enabled(member,db):return karbon_unavailable()
        binding=core._karbon_planner_credential_binding(db)
        user=db.query(m.User).filter_by(id=member.user_id,status='active').populate_existing().first()
        email=(user.email or '').strip().casefold() if user else ''
        if not email or not member.email or member.email.strip().casefold()!=email:return karbon_unavailable()
        now=datetime.now(timezone.utc).replace(tzinfo=None)
        key_at_start=cache_key(member,binding,email)
        snapshot=karbon_planning.read_snapshot(db,member,binding,email,now)
        cached=recent_read(key_at_start,now)
        if cached and (not snapshot or cached[1]>=snapshot.fetched_at):
            items,fetched,partial=cached;source='recent_snapshot'
        elif snapshot:
            items=snapshot.items;fetched=snapshot.fetched_at;partial=False;source='recent_snapshot'
        else:
            # Isolated quotas avoid consuming normal application request budgets.
            core._enforce_rate_limit(db,f'mcp-karbon-member:{member.tenant_id}:{member.id}',2,60)
            core._enforce_rate_limit(db,f'mcp-karbon-tenant:{member.tenant_id}',6,60)
            headers=core._karbon_headers(db)
            identity=core._karbon_pilot_dynamic_identity(db,member,headers)
            if not identity or identity[0]!=email:return karbon_unavailable()
            fetched=datetime.now(timezone.utc).replace(tzinfo=None)
            with httpx.Client(timeout=8,headers=headers,follow_redirects=False,trust_env=False) as http:
                items,_,partial=core._karbon_planner_fetch_pages(http,email.replace("'","''"))
            source='live'
        db.refresh(member)
        user=db.query(m.User).filter_by(id=member.user_id,status='active').populate_existing().first()
        if (not user or not member.email or not user.email or user.email.strip().casefold()!=email or member.email.strip().casefold()!=email
                or not core._karbon_planner_preview_enabled(member,db) or core._karbon_planner_credential_binding(db)!=binding):
            return karbon_unavailable()
        if not isinstance(items,list) or len(items)>2000 or key_at_start!=cache_key(member,binding,email):return karbon_unavailable()
        if source=='live':remember_read(key_at_start,items,fetched,partial,email)
        candidates=[r for item in items if (r:=core._karbon_planner_preview_row(item,email)) and safe_id(r['work_key'])]
        codes={r['client_code'] for r in candidates if r['client_code']}
        matches=scoped(db,member,m.Client).filter(func.upper(m.Client.code).in_(codes),m.Client.id!=core._unassigned_client_id(member.tenant_id)).all() if codes else []
        by_code={}
        for c in matches:by_code.setdefault(c.code.upper(),[]).append(c)
        link_keys={r['client_identity']:core._karbon_planner_link_key(binding,r['client_identity']) for r in candidates if r['client_identity']}
        settings=scoped(db,member,m.TenantSetting).filter(m.TenantSetting.key.in_(link_keys.values())).all() if link_keys else []
        saved_ids={r.key:r.value for r in settings}
        linked_clients={c.id:c for c in client_query(db,member).filter(m.Client.id.in_(set(saved_ids.values()))).all()} if saved_ids else {}
        # Current ownership is checked on local links; never reveal a colleague's tasks.
        keys={r['work_key'] for r in candidates}
        mapped={key for (key,) in scoped(db,member,m.KarbonPilotTaskMapping).with_entities(m.KarbonPilotTaskMapping.work_key).filter(
            m.KarbonPilotTaskMapping.work_key.in_(keys)).all()} if keys else set()
        planned={key for (key,) in scoped(db,member,m.KarbonPlannerWork).with_entities(m.KarbonPlannerWork.work_key).filter(
            m.KarbonPlannerWork.work_key.in_(keys)).all()} if keys else set()
        output=[];seen=set();today=planner.local_today(member).isoformat();actor=employee(member)
        for row in candidates:
            key=row['work_key'];saved_id=saved_ids.get(link_keys.get(row['client_identity']))
            if saved_id and saved_id not in linked_clients:continue
            c,_,visible=core._karbon_planner_saved_resolution(actor,row,by_code.get(row['client_code'],[]),linked_clients.get(saved_id))
            if not c or not visible or not planner.client_allowed(actor,c) or not safe_id(c.id) or key in seen:continue
            seen.add(key)
            norm=row['status'].replace(' ','').casefold()
            status=next((s for s in core._KARBON_PLANNER_ACTIVE_STATUSES if s.replace(' ','').casefold()==norm),None)
            if status is None:continue
            due=row['deadline_date']
            output.append(dict(work_id=key,client_id=c.id,client_name=display(c.name),title=display(row['title']),
                work_type=display(row['work_type']),status=status,secondary_status=display(row['secondary_status']),deadline=due,
                start_date=row['start_date'],overdue=bool(due and due<today),already_linked=key in mapped,already_planned=key in planned,
                needs_employee_confirmation=True))
        output.sort(key=lambda r:(r['deadline'] or '9999-12-31',r['work_id']))
        return dict(availability='available',source=source,fetched_at=fetched.isoformat()+'Z',items=output,partial=bool(partial),next_offset=None)
    except (HTTPException,httpx.HTTPError,ValueError,TypeError):
        return karbon_unavailable()


def karbon(db,member,p):
    if p.client_id:client(db,member,p.client_id)
    result=karbon_rows(db,member)
    rows=[r for r in result['items'] if (not p.client_id or r['client_id']==p.client_id) and
        (not p.work_type or r['work_type'].casefold()==p.work_type.casefold()) and (not p.status or r['status']==p.status) and (not p.overdue_only or r['overdue'])]
    items,nxt,partial=list_page(rows,p)
    return dict(result,items=items,next_offset=nxt,partial=result['partial'] or partial)


def type_item(r):
    periods=core._normalise_period_types(r.period_types) if r.is_billable else []
    return dict(name=display(r.name),allowed_period_types=periods,period_required_at_completion=bool(r.period_required and periods))


def _work_words(value):
    # Normalize punctuation, case and common billing label prefixes without
    # fuzzy matching unrelated words (e.g. tax must not match taxi).
    value = (value or '').strip().casefold()
    value = re.sub(r'^\s*(?:non[-\s]*billable|billable)\s*:\s*', '', value)
    value = re.sub(r'\bbook[\s_-]+keeping\b', 'bookkeeping', value)
    return ' '.join(re.findall(r'[^\W_]+', value))


def ordinary_template_policy(db, member, *, work_type='', task_type='', task_name='', template_task_id=None):
    """Apply existing tenant rules to ordinary MCP proposals as well as Karbon work.

    Match the declared work type and the actual requested labels independently;
    an unrelated billing type or renamed task must not override a known mapping.
    Prefer a more specific matching phrase over a contained, shorter name in
    the same label. Independent/conflicting matches require clarification.
    Template metadata also comes from the server, not the model.
    """
    rules, _ = core._karbon_template_rules(db)
    if not rules:
        return {'mode':'unmapped','work_type':'','template_id':None}
    labels = [work_type, task_type, task_name]
    if template_task_id:
        tt = scoped(db, member, m.TemplateTask).filter_by(id=template_task_id).first()
        template = scoped(db, member, m.Template).filter_by(id=tt.template_id).first() if tt else None
        if not tt or not template or excluded_type(tt.task_type):
            raise Unavailable()
        labels.extend([tt.task_type, tt.name, template.name])
    normalized = [(rule['work_type'], _work_words(rule['work_type'])) for rule in rules]
    def contains(text, phrase):
        return bool(phrase and (' '+phrase+' ') in (' '+text+' '))
    matches = set()
    for label in labels:
        words = _work_words(label)
        if not words:
            continue
        found = [(name, phrase) for name, phrase in normalized if contains(words, phrase)]
        # A longer contained label is more specific, e.g. Income Tax vs Tax.
        matches.update(name for name, phrase in found if not any(
            other != phrase and contains(other, phrase) for _, other in found))
    if len(matches) > 1:
        return {'mode':'blocked','work_type':'','template_id':None,'ambiguous':True}
    if not matches:
        return {'mode':'unmapped','work_type':'','template_id':None}
    work = next(iter(matches))
    if '[restricted]' in display(work) or not work:
        return {'mode':'blocked','work_type':'','template_id':None}
    return core._karbon_template_policy(db,member,work)


def context(db,member,p):
    kind='ordinary';work_id=p.karbon_work_id;previous=None;template_task_id=p.template_task_id;client_id=p.client_id
    selected_type=p.task_type;policy='unmapped';mapped_template=None;mapped_templates=[];mapped_work_type=None;note='Review required before creation.';status='review'
    karbon_source=None;karbon_fetched_at=None;karbon_partial=False
    if p.previous_task_id:
        kind='continuation'
        row=task_query(db,member).filter(m.TaskInstance.id==p.previous_task_id).first()
        if not row or excluded_type(row.task_type):raise Unavailable()
        groups,incomplete=parent_context(db,member,[row]);group=groups.get(row.id,{})
        if incomplete:raise Unavailable()
        work_id=group.get('linked_karbon_work_id')
        if not work_id or not group.get('planner_work_id') or not group.get('group_scope_complete'):raise Unavailable()
        previous=row.id;client_id=row.client_id;template_task_id=row.source_template_task_id;selected_type=row.task_type or ''
        if row.status!='submitted':status='blocked';note='Previous work must be submitted first.'
    elif work_id:kind='karbon'
    if work_id:
        result=karbon_rows(db,member)
        karbon_source=result['source'];karbon_fetched_at=result['fetched_at'];karbon_partial=result['partial']
        item=next((r for r in result['items'] if r['work_id']==work_id),None)
        if not item:
            # Do not distinguish missing vs out-of-scope records. A predecessor's
            # existing own client can be used only to return a blocked context.
            if kind!='continuation':raise Unavailable()
            status='blocked';note='Work could not be verified.';policy='blocked'
        else:
            if client_id and client_id!=item['client_id']:raise Unavailable()
            client_id=item['client_id']
            rule=({'mode':'blocked','template_id':None} if '[restricted]' in item['work_type']
                  else core._karbon_template_policy(db,member,item['work_type']))
            policy=rule['mode'];mapped_template=rule['template_id'];mapped_work_type=display(rule.get('work_type')) or None
            mapped_templates=rule.get('template_ids') or ([mapped_template] if mapped_template else [])
            if any(not safe_id(t) for t in mapped_templates):raise Unavailable()
            if policy=='blocked':status='blocked';note='Work could not be verified.'
            elif kind=='karbon' and (item['already_linked'] or item['already_planned']):status='blocked';note='Existing linked work must be reviewed.'
    client(db,member,client_id)
    if kind=='ordinary':
        rule=ordinary_template_policy(db,member,work_type=p.work_type,task_type=selected_type,
                                      task_name=p.task_name,template_task_id=template_task_id)
        policy=rule['mode'];mapped_template=rule['template_id']
        mapped_templates=rule.get('template_ids') or ([mapped_template] if mapped_template else [])
        mapped_work_type=display(rule.get('work_type')) or None
        if any(not safe_id(t) for t in mapped_templates):raise Unavailable()
        if policy=='blocked':
            status='blocked'
            note='More than one mapped work type matches; clarify or separate the work.' if rule.get('ambiguous') else 'Work could not be verified.'
    selected=None
    if template_task_id:
        tt=scoped(db,member,m.TemplateTask).filter_by(id=template_task_id).first()
        if not tt or not safe_id(tt.id) or excluded_type(tt.task_type) or not scoped(db,member,m.Template).filter_by(id=tt.template_id).first():raise Unavailable()
        if policy in ('mandatory','suggested') and tt.template_id not in mapped_templates:status='blocked';note='Select the required template.'
        elif policy!='blocked':selected=template_task(tt)
    elif policy=='mandatory':status='blocked';note='Select the required template.'
    role_rows=scoped(db,member,m.Role).order_by(m.Role.name,m.Role.id).limit(101).all()
    type_rows=scoped(db,member,m.TaskTypeOption).order_by(m.TaskTypeOption.name,m.TaskTypeOption.id).limit(101).all()
    selected_row=scoped(db,member,m.TaskTypeOption).filter_by(name=selected_type).first() if selected_type and not excluded_type(selected_type) else None
    classification_status=None
    classification_guidance=None
    if kind=='ordinary':
        classification_guidance=TASK_CLASSIFICATION_GUIDANCE
        if rule.get('ambiguous'):
            classification_status='conflicting_mappings'
        elif selected_type and not selected_row:
            classification_status='unknown_task_type'
        elif selected:
            classification_status='template_type_selected'
        elif selected_row:
            classification_status='configured_type_selected'
        else:
            classification_status='selection_needed'
    return dict(client_id=client_id,kind=kind,work_id=work_id,previous_task_id=previous,template_policy=policy,mapped_work_type=mapped_work_type,
        classification_status=classification_status,classification_guidance=classification_guidance,
        template_id=mapped_template if safe_id(mapped_template) else None,template_ids=mapped_templates,template_task=selected,task_type=type_item(selected_row) if selected_row else None,
        available_work_roles=[display(r.name) for r in role_rows[:100] if not HIDDEN.search(r.name)],
        available_task_types=[type_item(r) for r in type_rows[:100] if not excluded_type(r.name)],catalogue_partial=len(role_rows)>100 or len(type_rows)>100,
        karbon_source=karbon_source,karbon_fetched_at=karbon_fetched_at,karbon_partial=karbon_partial,
        requires_employee_confirmation=True,status=status,note=note)


HANDLERS={'search_clients':clients,'get_task_templates':templates,'get_client_bank_accounts':accounts,
          'get_my_karbon_work':karbon,'get_my_tasks':tasks,'get_my_plan':plan,'get_task_creation_context':context}


def execute_read(db,member,tool,args):
    if db.info.get('tenant_id')!=member.tenant_id or tool not in HANDLERS:raise Unavailable()
    input_model,output_model=CONTRACTS[tool]
    payload=input_model.model_validate(args)
    data=HANDLERS[tool](db,member,payload)
    return output_model.model_validate(data).model_dump(mode='json')
