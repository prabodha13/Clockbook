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
