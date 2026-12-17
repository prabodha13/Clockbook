"""Synthetic tenant work-type configuration and pilot task setup regression checks."""
from test_karbon_pilot_task_creation import pilot
import database
import models
import main

RULES = '/api/integrations/karbon/work-type-rules'


def make_admin(pilot):
    with database.SessionLocal() as db:
        db.info['tenant_id'] = pilot.tenant
        member = db.get(models.Member, pilot.member)
        member.role = 'super_admin'
        db.commit()


def template_id(pilot, task_id=None, tenant=None):
    with database.SessionLocal() as db:
        db.info['tenant_id'] = tenant or pilot.tenant
        return db.get(models.TemplateTask, task_id or pilot.tt).template_id


def configure(pilot, mode='mandatory', work_type='Bookkeeping', tid=None):
    make_admin(pilot)
    r = pilot.api.get(RULES, headers=pilot.headers)
    assert r.status_code == 200, r.text
    data = r.json()
    rule = {'work_type':work_type, 'template_id':tid or template_id(pilot), 'mode':mode}
    result = pilot.api.put(RULES, headers=pilot.headers, json={'rules':[rule], 'revision':data['revision']})
    assert result.status_code == 200, result.text
    return result.json()


def test_mandatory_rule_enforced_by_server_not_custom_form(pilot):
    pilot.row['WorkType'] = 'Bookkeeping'
    configure(pilot)
    ctx = pilot.context().json()['task_context']
    assert ctx['template_policy'] == {'mode':'mandatory','work_type':'Bookkeeping','template_id':template_id(pilot)}
    assert ctx['setup_allowed'] is True
    assert pilot.create([pilot.base]).status_code == 400
    with database.SessionLocal() as db:
        db.info['tenant_id'] = pilot.tenant
        other = models.Template(name='Unrelated',field='Accounts')
        db.add(other); db.flush()
        sub = models.TemplateTask(template_id=other.id, name='Unrelated task')
        db.add(sub); db.commit(); wrong = sub.id
    assert pilot.create([dict(pilot.base,source_template_task_id=wrong)]).status_code == 400
    assert pilot.counts() == (0,0)
    # Existing normal task creation is deliberately unchanged.
    assert pilot.api.post('/api/tasks',headers=pilot.headers,json=pilot.base).status_code == 201
    created = pilot.create([pilot.template,dict(pilot.base,source_template_task_id=pilot.tt2)])
    assert created.status_code == 201, created.text
    tasks = created.json()
    assert [t['name'] for t in tasks] == ['Bank reconciliation','Review purchases']
    assert tasks[0]['tracks_number_label'] == 'Transactions'
    assert tasks[0]['bank_account_id'] == pilot.bank
    assert pilot.create([pilot.template]).status_code == 409
    assert pilot.api.post(f"/api/tasks/{tasks[0]['id']}/start",headers=pilot.headers,json={'start_count':12}).status_code == 200
    assert pilot.api.post(f"/api/tasks/{tasks[1]['id']}/start",headers=pilot.headers,json={'start_count':5}).status_code == 200
    mapped = {t['name']:t['status'] for t in pilot.context().json()['task_context']['mapped_tasks']}
    assert mapped == {'Bank reconciliation':'paused','Review purchases':'running'}


def test_suggested_and_unmapped_allow_custom(pilot):
    pilot.row['WorkType']='Bookkeeping'
    configure(pilot,mode='suggested')
    assert pilot.context().json()['task_context']['template_policy']['mode']=='suggested'
    assert pilot.create([pilot.base]).status_code == 201
    pilot.row['WorkType']='Unmapped work'
    assert pilot.context().json()['task_context']['template_policy']['mode']=='unmapped'


def test_missing_work_type_and_deleted_template_fail_closed(pilot):
    configure(pilot)
    assert pilot.context().json()['task_context']['template_policy']['mode']=='blocked'
    assert pilot.create([pilot.base]).status_code == 409
    pilot.row['WorkType']='Bookkeeping'
    tid=template_id(pilot)
    with database.SessionLocal() as db:
        db.info['tenant_id']=pilot.tenant
        db.delete(db.get(models.Template,tid)); db.commit()
    assert pilot.context().json()['task_context']['template_policy']['mode']=='blocked'
    assert pilot.create([pilot.base]).status_code == 409
    assert pilot.counts()==(0,0)


def test_mapping_settings_permission_tenant_and_stale_revision(pilot):
    assert pilot.api.get(RULES,headers=pilot.headers).status_code==403
    make_admin(pilot)
    initial=pilot.api.get(RULES,headers=pilot.headers).json()
    own={'work_type':'Bookkeeping','template_id':template_id(pilot),'mode':'mandatory'}
    foreign={'work_type':'Bookkeeping','template_id':template_id(pilot,pilot.foreign_tt,pilot.other_tenant),'mode':'mandatory'}
    def put(rules, revision=initial['revision']):
        return pilot.api.put(RULES,headers=pilot.headers,json={'rules':rules,'revision':revision})
    assert put([foreign]).status_code==400
    assert put([own,dict(own,work_type=' bookkeeping ')]).status_code==400
    assert put([own]).status_code==200
    assert put([]).status_code==409
    with database.SessionLocal() as db:
        db.info['tenant_id']=pilot.other_tenant
        db.get(models.Member,pilot.other_member).role='super_admin';db.commit()
    other=pilot.api.get(RULES,headers={'Authorization':'Bearer '+pilot.other_token,'X-ClockBook-Instance':'pilot-instance'})
    assert other.status_code==200 and other.json()['rules']==[]


def test_new_client_setup_only_for_verified_missing_client(pilot,monkeypatch):
    pilot.row['WorkType']='Bookkeeping'; configure(pilot)
    pilot.row['ClientUserDefinedIdentifier']='NEW01';pilot.row['ClientName']='New synthetic client'
    data=pilot.context().json(); ctx=data['task_context']
    assert data['metadata']['match']=='not_found' and ctx['setup_allowed'] and not ctx['writable']
    # The ordinary client creation flow remains authoritative. Reopen work for fresh context.
    assert pilot.create([pilot.base]).status_code==409
    response=pilot.api.post('/api/clients',headers=pilot.headers,json={'name':'New synthetic client','code':'NEW01'})
    assert response.status_code==201,response.text
    client=response.json()['id']
    assert pilot.context().json()['task_context']['writable'] is True
    assert pilot.create([dict(pilot.template,client_id=client,bank_account_id=None)]).status_code==400
    bank=pilot.api.post('/api/bank-accounts',headers=pilot.headers,json={'client_id':client,'name':'Synthetic bank'})
    assert bank.status_code==201,bank.text
    created=pilot.create([dict(pilot.template,client_id=client,bank_account_id=bank.json()['id'])])
    assert created.status_code==201,created.text
    assert created.json()[0]['bank_account_id']==bank.json()['id']
    pilot.row['ClientName']='Conflicting name'
    assert not pilot.context().json()['task_context']['setup_allowed']


def test_setup_not_offered_for_unknown_or_conflict(pilot,monkeypatch):
    pilot.row['ClientUserDefinedIdentifier']=''; assert not pilot.context().json()['task_context']['setup_allowed']
    pilot.row['ClientUserDefinedIdentifier']='ABC001';pilot.row['ClientName']='Other name'
    assert not pilot.context().json()['task_context']['setup_allowed']
    pilot.row['ClientUserDefinedIdentifier']='NEW02';pilot.row['ClientName']='Missing new client'
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_TASK_CREATION_ENABLED','0')
    assert not pilot.context().json()['task_context']['setup_allowed']


def test_multiple_mapped_alternatives_and_tenant_validation(pilot):
    pilot.row['WorkType']='Bookkeeping'
    make_admin(pilot)
    with database.SessionLocal() as db:
        db.info['tenant_id']=pilot.tenant
        cleanup=models.Template(name='Bookkeeping Cleanup',field='Accounting')
        unrelated=models.Template(name='Unrelated',field='Accounting')
        empty=models.Template(name='Empty',field='Accounting')
        db.add_all([cleanup,unrelated,empty]);db.flush()
        task=models.TemplateTask(template_id=cleanup.id,name='Cleanup review',role='Reviewer',task_type='Bookkeeping')
        wrong=models.TemplateTask(template_id=unrelated.id,name='Wrong review',role='Reviewer',task_type='Bookkeeping')
        db.add_all([task,wrong]);db.commit()
        cleanup_id,cleanup_task,wrong_id,wrong_task,empty_id=cleanup.id,task.id,unrelated.id,wrong.id,empty.id
    original=template_id(pilot)
    foreign=template_id(pilot,pilot.foreign_tt,pilot.other_tenant)
    current=pilot.api.get(RULES,headers=pilot.headers).json()
    def save(ids,mode='mandatory',revision=None):
        return pilot.api.put(RULES,headers=pilot.headers,json={'revision':revision or current['revision'],'rules':[{'work_type':'Bookkeeping','mode':mode,'template_ids':ids}]})
    assert save([original,foreign]).status_code==400
    assert save([original,empty_id]).status_code==400
    assert save([original,original]).status_code==422
    assert save([]).status_code==422
    assert save([original,cleanup_id]).status_code==200
    assert save([original]).status_code==409
    data=pilot.api.get(RULES,headers=pilot.headers).json()
    assert data['rules']==[{'work_type':'Bookkeeping','mode':'mandatory','template_ids':[original,cleanup_id]}]
    ctx=pilot.context().json()['task_context']['template_policy']
    assert ctx=={'mode':'mandatory','work_type':'Bookkeeping','template_id':None,'template_ids':[original,cleanup_id]}
    cleanup_payload=dict(pilot.base,source_template_task_id=cleanup_task)
    wrong_payload=dict(pilot.base,source_template_task_id=wrong_task)
    assert pilot.create([pilot.base]).status_code==400
    assert pilot.create([wrong_payload]).status_code==400
    assert pilot.create([pilot.template,cleanup_payload]).status_code==400
    assert pilot.counts()==(0,0)
    result=pilot.create([cleanup_payload])
    assert result.status_code==201,result.text
    assert result.json()[0]['source_template_task_id']==cleanup_task
    # Removing an allowed choice invalidates outdated requests.
    assert save([original],revision=data['revision']).status_code==200
    assert pilot.create([cleanup_payload]).status_code==400


def test_suggested_mapping_limits_templates_but_keeps_custom(pilot):
    pilot.row['WorkType']='Bookkeeping'
    configure(pilot,mode='suggested')
    with database.SessionLocal() as db:
        db.info['tenant_id']=pilot.tenant
        template=models.Template(name='Unmapped alternative',field='Accounting')
        db.add(template);db.flush()
        task=models.TemplateTask(template_id=template.id,name='Wrong',role='Reviewer',task_type='Bookkeeping')
        db.add(task);db.commit();tid=task.id
    assert pilot.create([dict(pilot.base,source_template_task_id=tid)]).status_code==400
    assert pilot.create([pilot.base]).status_code==201
