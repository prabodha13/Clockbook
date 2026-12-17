"""Durable, employee-bound proposals and atomic browser approval receipts."""
import hashlib
import hmac
import json
import os
import time
import uuid
from datetime import datetime, timezone
from pydantic import ValidationError

import models as m
from mcp_phase1_policy import ENABLE_KEY, EPOCH_KEY, setting, lock_workspace, revision, member_grants
from mcp_write_contracts import WRITE_CONTRACTS, ProposalResult, ProposalItem, ResultItem, CreateProposal, PendingProposalItem, PendingProposal, PendingProposalsResult
from mcp_write_actions import (Rejected, require, work_keys, read_work, live_work, build, execute, own_task, reads, move_context)


PROPOSAL_TTL_SECONDS = 2 * 60 * 60


def enabled():
    return os.environ.get('CLOCKBOOK_MCP_PHASE34_ENABLED') == 'true'


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False, allow_nan=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode('utf-8')).hexdigest()


def now():
    return int(time.time())


def active_grant(db, member, *, key=None, issued=None, lock=False):
    require(enabled() and db.info.get('tenant_id')==member.tenant_id)
    tenant_id=member.tenant_id
    # Explicit per-employee write opt-in in addition to existing MCP grants.
    allowed={x.strip() for x in os.environ.get('CLOCKBOOK_MCP_PHASE34_WRITE_ALLOWLIST','').split(',') if x.strip()}
    require(f'{tenant_id}:{member.id}' in allowed)
    tenant = lock_workspace(db, tenant_id) if lock else db.query(m.Tenant).filter_by(id=tenant_id,status='active').populate_existing().first()
    require(tenant is not None)
    q=db.query(m.Member).filter_by(tenant_id=tenant_id,id=member.id).populate_existing()
    if lock:q=q.with_for_update()
    actual=q.first()
    require(actual and actual.user_id and actual.user_id==member.user_id)
    userq=db.query(m.User).filter_by(id=actual.user_id,status='active').populate_existing()
    if lock:userq=userq.with_for_update()
    require(userq.first() is not None)
    flag=setting(db,tenant_id,ENABLE_KEY)
    require(flag and flag.value=='true')
    bindings=member_grants(db,tenant_id).get(actual.id,[])
    require(len(bindings)==1)
    row,data=bindings[0]
    require((key is None or row.key==key) and data.get('enabled') is True and data.get('user_id')==actual.user_id)
    epoch=setting(db,tenant_id,EPOCH_KEY)
    minimum=max(int(epoch.value) if epoch else 0,data.get('not_before') if type(data.get('not_before')) is int else now()+1)
    require(issued is None or issued>=minimum)
    return actual,row.key,revision(db,tenant_id)


def browser_session(db,member,*,lock=False):
    """Existing browser identity plus mandatory bound, live instance for approvals."""
    token,instance=db.info.get('session_token'),db.info.get('clockbook_instance_id')
    require(token and instance)
    q=db.query(m.Session).filter_by(tenant_id=member.tenant_id,member_id=member.id,token=token).populate_existing()
    if lock:q=q.with_for_update()
    session=q.first()
    require(session and session.instance_id==instance and session.user_id==member.user_id and session.last_seen_at)
    age=(datetime.now(timezone.utc).replace(tzinfo=None)-session.last_seen_at).total_seconds()
    require(0<=age<=75)


def audit(db,member,action,outcome,proposal_id=None,task_ids=None):
    changes={'source':'mcp','outcome':outcome}
    if task_ids is not None:changes['task_ids']=task_ids
    db.add(m.AuditEvent(tenant_id=member.tenant_id,actor_member_id=member.id,action=action,
                       entity_type='mcp_action_proposal',entity_id=proposal_id,changes=changes))


def lookup(db,member,identifier,*,lock=False):
    q=db.query(m.McpActionProposal).filter_by(tenant_id=member.tenant_id,member_id=member.id,
                                               user_id=member.user_id,id=identifier).populate_existing()
    if lock:q=q.with_for_update()
    row=q.first();require(row is not None)
    return row


def by_request(db,member,request_id):
    return db.query(m.McpActionProposal).filter_by(tenant_id=member.tenant_id,member_id=member.id,
                                                   user_id=member.user_id,request_id=request_id).populate_existing().first()


def payload_for(row):
    require(row.kind in ('prepare_task_creation','prepare_work_plan'))
    return WRITE_CONTRACTS[row.kind][0].model_validate(row.payload)


def binding_digest(kind,payload,preview,policy_revision):
    return digest({'kind':kind,'payload':payload,'preview':preview,'policy_revision':policy_revision})


def check_row(db,member,row,*,lock=False):
    actual,key,rev=active_grant(db,member,key=row.grant_key,issued=row.token_issued_at,lock=lock)
    # A policy revision change invalidates all outstanding proposals. A receipt
    # is still subject to the current identity and client/task scope checks.
    require(row.state in ('pending','executed'))
    require(row.state=='executed' or rev==row.policy_revision)
    require(hmac.compare_digest(row.digest,binding_digest(row.kind,row.payload,row.preview,row.policy_revision)))
    return actual


def output(db,member,row):
    # Recheck scope on persisted previews and receipts, including after a pod
    # change, reassignment, or Karbon access revocation. Never return raw rows.
    items=[ProposalItem.model_validate(i) for i in row.preview]
    for item in items:
        reads.client(db,member,item.client_id)
        if item.karbon_work_id:
            require(reads.core._karbon_planner_preview_enabled(member,db))
        for tid in (item.task_id,item.previous_task_id):
            if tid:own_task(db,member,tid)
    results=[ResultItem.model_validate(i) for i in row.result] if row.state=='executed' else []
    for item in results:own_task(db,member,item.task_id)
    status='executed' if row.state=='executed' else ('expired' if now()>=row.expires_at else 'awaiting_confirmation')
    instructions={'executed':'This proposal has been executed.','expired':'This proposal expired. Prepare a new proposal.',
                  'awaiting_confirmation':'Review and approve this proposal in ClockBook Planner.'}
    if status=='awaiting_confirmation' and any(i.operation=='configure' for i in items):
        instructions[status]='Complete template setup in ClockBook Plan Studio before approving.'
    # Expired pending proposals do not need to disclose historical labels.
    return ProposalResult(proposal_id=row.id,status=status,expires_at=row.expires_at,
                         items=[] if status=='expired' else items,results=results,instruction=instructions[status]).model_dump(mode='json')


def prepare_browser_plan(core,db,member,payload):
    """Stage a move through the employee's live browser, not an OAuth token.

    The stored issue timestamp is the current browser preparation time. It
    binds the proposal to the current grant/epoch exactly like model drafts.
    """
    browser_session(db,member)
    member,key,_=active_grant(db,member)
    issued=now()
    return prepare(core,db,member,'prepare_work_plan',payload.model_dump(mode='json'),
                   key,issued,issued+75,browser=True)


def prepare(core,db,member,tool,args,grant_key,issued,expires,*,browser=False):
    require(not browser or tool=='prepare_work_plan')
    if browser:browser_session(db,member)
    event='mcp_proposal_browser_prepare' if browser else 'mcp_proposal_prepare'
    payload=WRITE_CONTRACTS[tool][0].model_validate(args)
    req=payload.model_dump(mode='json')
    request_hash=digest({'kind':tool,'payload':req})
    require(now()<expires)
    # Rate limiting commits independently. No operational changes have been staged.
    core._enforce_rate_limit(db,f'mcp-proposal-member:{member.tenant_id}:{member.id}',12,60)
    core._enforce_rate_limit(db,f'mcp-proposal-tenant:{member.tenant_id}',40,60)
    existing=by_request(db,member,payload.request_id)
    if existing and not browser:
        actual=check_row(db,member,existing)
        require(hmac.compare_digest(existing.request_hash,request_hash))
        response=output(db,actual,existing)
        audit(db,actual,event,'replayed',existing.id);db.commit()
        return response
    # Cached work is only a proposed preview, never write authority. These reads
    # may charge independent API quotas; no transaction locks have been acquired.
    keys=work_keys(db,member,payload)
    works=read_work(db,member,keys)
    # Serialize proposal creation and grant changes. PostgreSQL is mandatory for
    # deployment; SQLite is used only for single-threaded source tests.
    member,_,rev=active_grant(db,member,key=grant_key,issued=issued,lock=True)
    if browser:browser_session(db,member,lock=True)
    require(now()<expires)
    existing=by_request(db,member,payload.request_id)
    if existing:
        check_row(db,member,existing)
        require(hmac.compare_digest(existing.request_hash,request_hash))
        response=output(db,member,existing)
        audit(db,member,event,'replayed',existing.id);db.commit()
        return response
    # Never allow an employee or a model to accumulate an unlimited pending queue.
    pending=db.query(m.McpActionProposal).filter_by(tenant_id=member.tenant_id,member_id=member.id,state='pending').filter(m.McpActionProposal.expires_at>now()).limit(11).all()
    require(len(pending)<10)
    if tool=='prepare_work_plan':
        # Neither a browser drop nor a new model plan should silently duplicate
        # an outstanding move. Grant changes and expired proposals are excluded.
        task_ids={move.task_id for move in payload.moves}
        for prior in pending:
            if (prior.kind=='prepare_work_plan' and prior.user_id==member.user_id
                and prior.grant_key==grant_key and prior.policy_revision==rev):
                require(not any(item.get('task_id') in task_ids for item in prior.preview))
    prepared=build(core,db,member,payload,works)
    preview=prepared.projection()
    if tool=='prepare_task_creation':
        # Do not duplicate a linked work request with an unresolved/configured
        # proposal or duplicate an unresolved ordinary request.
        for prior in pending:
            if prior.user_id!=member.user_id or prior.grant_key!=grant_key or prior.policy_revision!=rev:
                continue
            for old in prior.preview:
                for new in preview:
                    if 'configure' not in (old['operation'],new['operation']):
                        continue
                    same_link=bool(new.get('karbon_work_id') and new['karbon_work_id']==old.get('karbon_work_id'))
                    same_ordinary=(not new.get('karbon_work_id') and not old.get('karbon_work_id') and
                        new.get('client_id')==old.get('client_id') and new.get('planned_date')==old.get('planned_date') and
                        all((new.get(k) or '').strip().casefold()==(old.get(k) or '').strip().casefold() for k in ('name','task_type')))
                    require(not (same_link or same_ordinary))
    created=now()
    require(created<expires)
    # A draft is not an OAuth credential or approval. The short-lived token
    # must be valid during preparation, but the employee may review the draft
    # later using their independently authenticated, live ClockBook session.
    # Current grants, policy revision, task scope, data and explicit approval
    # are still checked on every review/approval; retries never renew the draft.
    row=m.McpActionProposal(tenant_id=member.tenant_id,member_id=member.id,user_id=member.user_id,
        request_id=payload.request_id,request_hash=request_hash,grant_key=grant_key,policy_revision=rev,
        token_issued_at=issued,kind=tool,payload=req,preview=preview,digest=binding_digest(tool,req,preview,rev),
        state='pending',created_at=created,expires_at=created+PROPOSAL_TTL_SECONDS,result=[])
    db.add(row);db.flush()
    response=output(db,member,row)
    audit(db,member,event,'success',row.id);db.commit()
    return response


def receipt(db,member,identifier):
    row=lookup(db,member,identifier)
    actual=check_row(db,member,row)
    response=output(db,actual,row)
    audit(db,actual,'mcp_proposal_receipt','success',row.id);db.commit()
    return response


def draft_groups(db,member,row):
    """Stable indices for inseparable linked imports/reschedules in a draft."""
    payload=payload_for(row)
    moves=move_context(db,member,payload) if not isinstance(payload,CreateProposal) else {}
    groups={}
    labels=[]
    for i,item in enumerate(row.preview):
        group=moves.get(item.get('task_id'),{})
        key=('karbon',item['karbon_work_id']) if item.get('karbon_work_id') else (
            ('planner',group['planner_work_id']) if group.get('planner_work_id') else ('row',i))
        labels.append(groups.setdefault(key,i))
    return labels


def browser_detail(db, member, row, result):
    return dict(result,digest=row.digest,groups=draft_groups(db,member,row)
                if result['status']=='awaiting_confirmation' else [])


def revised_payload(row, items, *, split=False):
    payload=payload_for(row)
    field='tasks' if isinstance(payload,CreateProposal) else 'moves'
    date_field='planned_date' if field=='tasks' else 'new_planned_date'
    old=row.payload[field]
    chosen={i.index:i.planned_date for i in items}
    require(all(0<=i<len(old) for i in chosen))
    rows=[]
    preview=[]
    changed=False
    for index in sorted(chosen):
        raw=dict(old[index])
        changed |= raw[date_field]!=chosen[index]
        raw[date_field]=chosen[index]
        rows.append(raw)
        preview.append(row.preview[index])
    require(not split or not changed)
    if not rows:return None,[],False
    data=dict(row.payload,**{field:rows})
    return WRITE_CONTRACTS[row.kind][0].model_validate(data),preview,changed


def edit_draft(core,db,member,identifier,edit):
    """Change only pending draft metadata. Approval remains a separate action.

    A split preserves unselected work and the original expiry. The original
    idempotency request hash is never reset by a browser edit.
    """
    browser_session(db,member)
    row=lookup(db,member,identifier)
    member=check_row(db,member,row)
    require(row.state=='pending' and now()<row.expires_at and hmac.compare_digest(row.digest,edit.digest))
    # Date edits need the normal business validator. Fetch proposed Karbon
    # context outside transaction locks, since its quota accounting can commit.
    candidate,_,changed=revised_payload(row,edit.items,split=edit.action=='split')
    works=read_work(db,member,work_keys(db,member,candidate)) if changed else {}
    core._enforce_rate_limit(db,f'mcp-draft-edit:{member.tenant_id}:{member.id}',60,60)
    member,_,rev=active_grant(db,member,key=row.grant_key,issued=row.token_issued_at,lock=True)
    browser_session(db,member,lock=True)
    row=lookup(db,member,identifier,lock=True)
    member=check_row(db,member,row)
    require(row.state=='pending' and now()<row.expires_at and row.policy_revision==rev and hmac.compare_digest(row.digest,edit.digest))
    # The prior digest binds indices, current dates and all original business fields.
    labels=draft_groups(db,member,row)
    selection={i.index:i.planned_date for i in edit.items}
    for label in set(labels):
        indexes=[i for i,g in enumerate(labels) if g==label]
        included=[i for i in indexes if i in selection]
        require(not included or len(included)==len(indexes))
        require(len({selection[i] for i in included})<=1)
    candidate,preview,changed=revised_payload(row,edit.items,split=edit.action=='split')
    if changed:
        require(work_keys(db,member,candidate)==set(works))
        preview=build(core,db,member,candidate,works).projection()
    if edit.action=='split':
        require(candidate is not None and len(selection)<len(labels))
        count=db.query(m.McpActionProposal).filter_by(tenant_id=member.tenant_id,member_id=member.id,state='pending').filter(m.McpActionProposal.expires_at>now()).count()
        # One bounded browser-only split slot allows selected approval even
        # when all ten MCP draft slots are occupied. Failed splits stay visible.
        require(count<11)
        from mcp_write_contracts import DraftItemSelection
        remainder=[DraftItemSelection(index=i,planned_date=item['planned_date']) for i,item in enumerate(row.preview) if i not in selection]
        other,other_preview,_=revised_payload(row,remainder)
        req=candidate.model_dump(mode='json')
        req['request_id']='browser_split_'+uuid.uuid4().hex
        child=m.McpActionProposal(tenant_id=row.tenant_id,member_id=row.member_id,user_id=row.user_id,
            request_id=req['request_id'],request_hash=digest({'kind':row.kind,'payload':req}),grant_key=row.grant_key,
            policy_revision=row.policy_revision,token_issued_at=row.token_issued_at,kind=row.kind,payload=req,preview=preview,
            digest=binding_digest(row.kind,req,preview,row.policy_revision),state='pending',created_at=row.created_at,expires_at=row.expires_at,result=[])
        db.add(child)
        row.payload=other.model_dump(mode='json')
        row.preview=other_preview
        row.digest=binding_digest(row.kind,row.payload,row.preview,row.policy_revision)
        db.flush()
        response={'proposal':browser_detail(db,member,row,output(db,member,row)),
                  'split':browser_detail(db,member,child,output(db,member,child))}
        audit(db,member,'mcp_proposal_split','success',row.id)
        audit(db,member,'mcp_proposal_split','success',child.id)
    elif candidate is None:
        row.state='discarded'
        response={'proposal':None,'split':None}
        audit(db,member,'mcp_proposal_discard','success',row.id)
    else:
        row.payload=candidate.model_dump(mode='json')
        row.preview=preview
        row.digest=binding_digest(row.kind,row.payload,row.preview,row.policy_revision)
        response={'proposal':browser_detail(db,member,row,output(db,member,row)),'split':None}
        audit(db,member,'mcp_proposal_edit','success',row.id)
    require(now()<row.expires_at)
    db.commit()
    return response


def pending_rows(db,member,key,rev,*,limit=11):
    # The browser inbox and OAuth discovery use the same exact scope and order.
    # Neither caller can select another tenant, employee, user or grant.
    return (db.query(m.McpActionProposal)
            .filter_by(tenant_id=member.tenant_id,member_id=member.id,user_id=member.user_id,
                       grant_key=key,policy_revision=rev,state='pending')
            .filter(m.McpActionProposal.expires_at>now())
            .order_by(m.McpActionProposal.created_at.desc(),m.McpActionProposal.id.desc())
            .limit(limit).populate_existing().all())


def model_pending_proposals(db,member,*,grant_key,issued,expires):
    """Read the employee's live draft inbox using the existing OAuth/grant gates.

    Mirrors the browser's scope and integrity checks. A fresh browser session
    is not needed for this strictly read-only projection; approval still is.
    No Karbon fetch, task update, draft edit, digest or operational write.
    """
    require(now()<expires)
    member,key,rev=active_grant(db,member,key=grant_key,issued=issued)
    scope=(member.tenant_id,member.id,member.user_id,member.pod_id,member.role,member.email)
    rows=pending_rows(db,member,key,rev,limit=12)
    partial=len(rows)>11
    proposals=[]
    for row in rows[:11]:
        try:
            actual=check_row(db,member,row)
            result=output(db,actual,row)
            if result['status']!='awaiting_confirmation':
                continue
            require(bool(result['items']))
            groups=draft_groups(db,actual,row)
            require(len(groups)==len(result['items']))
            items=[]
            for item,group in zip(result['items'],groups):
                # Explicit minimal projection; omit bank labels, internal
                # approval hashes, role/tenant bindings, results and raw payload.
                if item.get('bank_account_id'):
                    require(reads.scoped(db,actual,m.BankAccount).filter_by(
                        id=item['bank_account_id'],client_id=item['client_id']).first() is not None)
                fields={name:item[name] for name in PendingProposalItem.model_fields if name!='group_index'}
                items.append(PendingProposalItem(**fields,group_index=group))
            proposals.append(PendingProposal(proposal_id=result['proposal_id'],
                status='awaiting_confirmation',created_at=row.created_at,expires_at=result['expires_at'],items=items))
        except (Rejected,reads.Unavailable,ValidationError,ValueError,TypeError,KeyError):
            # Invalid, stale or out-of-scope drafts are never exposed. Tell
            # the model not to infer that this is a complete duplicate check.
            partial=True
    actual,current_key,current_rev=active_grant(db,member,key=grant_key,issued=issued)
    require(current_key==key and current_rev==rev and
            (actual.tenant_id,actual.id,actual.user_id,actual.pod_id,actual.role,actual.email)==scope)
    as_of=now()
    require(as_of<expires)
    return PendingProposalsResult(as_of=as_of,partial=partial,
        proposals=[p for p in proposals if p.expires_at>as_of]).model_dump(mode='json')


def pending_proposals(db, member, *, details=False):
    """Browser-only, bounded discovery; detailed mode returns only the actor's digest-bound drafts."""
    browser_session(db,member)
    member,key,rev=active_grant(db,member)
    rows=pending_rows(db,member,key,rev)
    proposals=[]
    for row in rows:
        try:
            actual=check_row(db,member,row)
            result=output(db,actual,row)
            if result['status']!='awaiting_confirmation' or not result['items']:
                continue
            first=result['items'][0]
            if details:
                proposals.append(browser_detail(db,actual,row,result))
                continue
            proposals.append({'proposal_id':result['proposal_id'],'created_at':row.created_at,
                              'expires_at':result['expires_at'],'operation':first['operation'],
                              'name':first['name'],'client_name':first['client_name'],
                              'item_count':len(result['items'])})
        except (Rejected,reads.Unavailable,ValidationError):
            # Policy, ownership, scope or a malformed preview can invalidate a draft.
            continue
    # Recheck the current policy and live session before returning any metadata.
    browser_session(db,member)
    _,current_key,current_rev=active_grant(db,member)
    require(current_key==key and current_rev==rev)
    response={'proposals':proposals}
    if details:
        response['can_close_karbon']=bool(reads.karbon_planning.write_allowed(reads.core,db,member,'allow_status_changes')) if any(i.get('karbon_work_id') for p in proposals for i in p['items']) else False
    return response


def review(db,member,identifier):
    browser_session(db,member)
    row=lookup(db,member,identifier)
    member=check_row(db,member,row)
    response=browser_detail(db,member,row,output(db,member,row))
    audit(db,member,'mcp_proposal_review','success',row.id);db.commit()
    return response


def approve(core,db,member,identifier,approval):
    browser_session(db,member)
    row=lookup(db,member,identifier)
    member=check_row(db,member,row)
    require(approval.confirm is True and hmac.compare_digest(row.digest,approval.digest))
    # Receipt replay is a read, not another mutation. Lock before returning to
    # avoid racing the pending approval transaction.
    if row.state=='executed':
        response=output(db,member,row)
        audit(db,member,'mcp_proposal_approve','replayed',row.id);db.commit()
        return response
    require(now()<row.expires_at and not any(i.get('operation')=='configure' for i in row.preview))
    # Charge approval requests before acquiring locks or preparing a mutation.
    core._enforce_rate_limit(db,f'mcp-approval-member:{member.tenant_id}:{member.id}',10,60)
    core._enforce_rate_limit(db,f'mcp-approval-tenant:{member.tenant_id}',30,60)
    payload=payload_for(row)
    keys=work_keys(db,member,payload)
    works,verified=live_work(core,db,member,keys)
    # Grant revocation and duplicate approvals are serialized with execution.
    member,_,rev=active_grant(db,member,key=row.grant_key,issued=row.token_issued_at,lock=True)
    browser_session(db,member,lock=True)
    row=lookup(db,member,identifier,lock=True)
    member=check_row(db,member,row)
    require(hmac.compare_digest(row.digest,approval.digest))
    if row.state=='executed':
        response=output(db,member,row)
        audit(db,member,'mcp_proposal_approve','replayed',row.id);db.commit()
        return response
    require(now()<row.expires_at and row.policy_revision==rev)
    require(payload.model_dump(mode='json')==row.payload)
    # Match existing Karbon lock order. Live work and credential identity were
    # verified above; recheck the binding and local permission after locking.
    for key in sorted(keys):
        reads.karbon_planning._lock(core,db,member,key)
        require(verified[key][1]==core._karbon_planner_credential_binding(db))
        user=db.query(m.User).filter_by(id=member.user_id,status='active').populate_existing().first()
        require(user and all(email and email.strip().casefold()==verified[key][0]['_verified_email'] for email in (member.email,user.email)))
    prepared=build(core,db,member,payload,works,lock=True)
    require(not any(i.operation=='configure' for i in prepared.items))
    require(canonical(prepared.projection())==canonical(row.preview))
    require(not any(i.requires_outstanding_confirmation for i in prepared.items) or approval.confirm_outstanding is True)
    require(not any(i.after_deadline for i in prepared.items) or approval.confirm_late is True)
    require(now()<row.expires_at)
    # Core operations use one caller-owned transaction, including the receipt.
    db.info['actor_member_id']=member.id
    results=execute(core,db,member,prepared,verified)
    row.state='executed';row.approved_at=now();row.result=results
    response=output(db,member,row)
    audit(db,member,'mcp_proposal_approve','success',row.id,[r['task_id'] for r in results])
    db.commit()
    return response
