"""Employee-only completion of non-executable template drafts.

No route here is available through the MCP transport. A setup saves draft
metadata only; bank labels are a separate, explicitly confirmed browser action.
"""
import hmac
from sqlalchemy import func, text
import models as m
import karbon_planning as kp
from mcp_write_actions import reads, require, setup_policy, work_keys, read_work, build, safe
from mcp_write_contracts import CreateProposal, Ordinary, KarbonImport, TemplateSetup
from mcp_write_service import (browser_session, lookup, check_row, active_grant, now,
                               payload_for, binding_digest, browser_detail, output, audit)


def setup_row(db, member, identifier, digest, *, lock=False):
    browser_session(db, member, lock=lock)
    row = lookup(db, member, identifier, lock=lock)
    member = check_row(db, member, row)
    require(row.state == 'pending' and now() < row.expires_at and hmac.compare_digest(row.digest, digest))
    payload = payload_for(row)
    require(isinstance(payload, CreateProposal) and len(payload.tasks) == 1 and isinstance(payload.tasks[0], TemplateSetup))
    return member, row, payload


def context(core, db, member, identifier, request):
    member, row, payload = setup_row(db, member, identifier, request.digest)
    works = read_work(db, member, work_keys(db, member, payload))
    member, row, payload = setup_row(db, member, identifier, request.digest)
    c, rule, _, _ = setup_policy(core, db, member, payload.tasks[0], works)
    allowed = kp.mapped_template_ids(rule)
    templates = reads.scoped(db, member, m.Template).filter(m.Template.id.in_(allowed)).order_by(m.Template.name).all()
    options = []
    for t in templates:
        tasks = reads.scoped(db, member, m.TemplateTask).filter_by(template_id=t.id).order_by(m.TemplateTask.position,m.TemplateTask.id).limit(101).all()
        require(len(tasks) <= 100)
        options.append(dict(template_id=t.id, name=safe(t.name), tasks=[reads.template_task(tt) for tt in tasks if reads.safe_id(tt.id) and not reads.excluded_type(tt.task_type)]))
    roles = reads.scoped(db, member, m.Role).order_by(m.Role.name).limit(201).all()
    types = reads.scoped(db, member, m.TaskTypeOption).order_by(m.TaskTypeOption.name).limit(201).all()
    accounts = reads.scoped(db, member, m.BankAccount).filter_by(client_id=c.id).order_by(m.BankAccount.name,m.BankAccount.id).limit(201).all()
    require(max(len(roles),len(types),len(accounts)) <= 200)
    return dict(client_name=safe(c.name),work_type=safe(rule['work_type']),planned_date=payload.tasks[0].planned_date,
                templates=options,roles=[reads.display(r.name) for r in roles if '[restricted]' not in reads.display(r.name)],
                task_types=[reads.display(t.name) for t in types if not reads.excluded_type(t.name)],
                # Browser-only labels; never returned by model tools.
                bank_accounts=[dict(account_id=a.id,label=a.name) for a in accounts if reads.safe_id(a.id)],max_tasks=10)


def locked_setup(core, db, member, identifier, request):
    member, row, payload = setup_row(db, member, identifier, request.digest)
    works = read_work(db, member, work_keys(db, member, payload))
    core._enforce_rate_limit(db, f'mcp-template-setup:{member.tenant_id}:{member.id}', 30, 60)
    member, _, _ = active_grant(db, member, key=row.grant_key, issued=row.token_issued_at, lock=True)
    member, row, payload = setup_row(db, member, identifier, request.digest, lock=True)
    if db.get_bind().dialect.name == 'postgresql':
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:scope))"), {"scope": f"karbon-template-rules:{member.tenant_id}"})
    require(work_keys(db, member, payload) == set(works))
    c, rule, work, name = setup_policy(core, db, member, payload.tasks[0], works)
    return member, row, payload, works, c, rule, work


def complete(core, db, member, identifier, request):
    member, row, payload, works, c, rule, work = locked_setup(core, db, member, identifier, request)
    require(request.template_id in kp.mapped_template_ids(rule))
    source = payload.tasks[0]
    tasks = []
    for choice in request.tasks:
        tt = reads.scoped(db, member, m.TemplateTask).filter_by(id=choice.template_task_id, template_id=request.template_id).first()
        require(tt is not None and not reads.excluded_type(tt.task_type))
        fields = dict(client_id=c.id,planned_date=source.planned_date,**choice.model_dump(mode='json'))
        if work:
            tasks.append(KarbonImport(kind='karbon_import',karbon_work_id=source.karbon_work_id,expected_deadline=source.expected_deadline,**fields))
        else:
            tasks.append(Ordinary(kind='ordinary',work_type=rule['work_type'],**fields))
    candidate = CreateProposal(request_id=payload.request_id,tasks=tasks)
    prepared = build(core,db,member,candidate,works,lock=True)
    require(not any(i.operation=='configure' for i in prepared.items))
    row.payload = candidate.model_dump(mode='json')
    row.preview = prepared.projection()
    row.digest = binding_digest(row.kind,row.payload,row.preview,row.policy_revision)
    require(now() < row.expires_at)
    response = browser_detail(db,member,row,output(db,member,row))
    audit(db,member,'mcp_proposal_setup','success',row.id)
    db.commit()
    return response


def add_bank(core, db, member, identifier, request):
    member, row, payload, works, c, rule, work = locked_setup(core, db, member, identifier, request)
    require(request.confirm is True)
    # Only a client-scoped, actually applicable template may request a bank label.
    require(reads.scoped(db,member,m.TemplateTask).filter(
        m.TemplateTask.template_id.in_(kp.mapped_template_ids(rule)),m.TemplateTask.requires_bank_account.is_(True)).first())
    name = request.name.strip()
    require(name and reads.account_label(name)==name and '[restricted]' not in name)
    # Lock this client's row to serialize this browser action and avoid duplicate
    # account labels when a user retries or two setup panels are open.
    require(reads.client_query(db,member).filter(m.Client.id==c.id).with_for_update().first())
    account = reads.scoped(db,member,m.BankAccount).filter_by(client_id=c.id).filter(
        func.lower(func.trim(m.BankAccount.name))==name.lower()).first()
    if account is None:
        account = m.BankAccount(tenant_id=member.tenant_id,client_id=c.id,name=name)
        db.add(account)
        db.flush()
        db.add(m.AuditEvent(tenant_id=member.tenant_id,actor_member_id=member.id,action='mcp_studio_bank_account_create',
            entity_type='BankAccount',entity_id=account.id,changes={'source':'plan_studio_browser','client_id':c.id,'proposal_id':row.id}))
    require(now() < row.expires_at)
    result = dict(account_id=account.id,label=account.name)
    db.commit()
    return result
