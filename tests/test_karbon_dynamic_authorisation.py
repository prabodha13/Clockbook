"""Dynamic pilot access uses synthetic API responses, never real client data."""
from types import SimpleNamespace
import httpx
import pytest
import main, models, database
from test_karbon_pilot_task_creation import pilot

@pytest.fixture
def dynamic(pilot, monkeypatch):
    p = pilot
    with database.SessionLocal() as db:
        db.info['skip_tenant_scope'] = True
        email = db.get(models.Member, p.member).email
    p.email = email
    p.users = {'value': [{'Id': 'UserABC', 'EmailAddress': email}]}
    p.row['AssigneeEmailAddress'] = email
    p.user_status = 200
    p.work_status = 200
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_DYNAMIC_PUBLIC_TENANTS', p.tenant)
    monkeypatch.delenv('CLOCKBOOK_KARBON_PILOT_WORK_ALLOWLIST')
    class Client:
        def __init__(self, **kwargs):
            assert kwargs['follow_redirects'] is False
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def get(self, url, params=None):
            p.calls.append(url)
            if url.endswith('/Users'):
                assert params['$filter'] == f"EmailAddress eq '{email}'"
                assert params['$top'] == 2
                return SimpleNamespace(status_code=p.user_status, json=lambda:p.users)
            assert url == 'https://api.karbonhq.com/v3/WorkItems/' + p.work
            p.before_response()
            return SimpleNamespace(status_code=p.work_status, json=lambda:p.row.copy())
    monkeypatch.setattr(main, 'httpx', SimpleNamespace(Client=Client, HTTPError=httpx.HTTPError))
    return p

@pytest.mark.parametrize('mode', ['assignee','role'])
def test_dynamic_create_and_recheck(dynamic, mode):
    p = dynamic
    if mode == 'role':
        p.row['AssigneeEmailAddress'] = 'other@example.com'
        p.row['UserRoleAssignments'] = [{'UserProfileKey':'UserABC','RoleKey':'RoleABC'}]
    context = p.context().json()
    assert context['available'] and context['task_context']['writable'], context
    assert p.create([p.template]).status_code == 201
    assert p.counts() == (1,1)
    p.row['AssigneeEmailAddress'] = 'other@example.com'
    p.row['UserRoleAssignments'] = []
    denied = p.context().json()
    assert denied['reason'] == 'work_not_authorised' and 'metadata' not in denied
    assert p.create([p.template]).status_code == 403
    assert p.counts() == (1,1)

@pytest.mark.parametrize('case', ['unassigned','wrong_email','duplicate','paged','inactive','api_error','wrong_pod','missing_code','name_conflict','work_404','member_email_changed','pilot_disabled'])
def test_dynamic_denies_without_manual_fallback(dynamic, monkeypatch, case):
    p = dynamic
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_WORK_ALLOWLIST', p.pair+':'+p.work)
    if case == 'unassigned': p.row['AssigneeEmailAddress'] = 'other@example.com'
    elif case == 'wrong_email': p.users['value'][0]['EmailAddress'] = 'other@example.com'
    elif case == 'duplicate': p.users['value'].append(p.users['value'][0].copy())
    elif case == 'paged': p.users['@odata.nextLink'] = 'https://invalid.example'
    elif case == 'inactive': p.users['value'][0]['IsActive'] = False
    elif case == 'api_error': p.user_status = 429
    elif case == 'missing_code': p.row['ClientUserDefinedIdentifier'] = None
    elif case == 'name_conflict': p.row['ClientName'] = 'Wrong name'
    elif case == 'work_404': p.work_status = 404
    elif case == 'pilot_disabled': monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ENABLED','0')
    elif case in ('wrong_pod','member_email_changed'):
        with database.SessionLocal() as db:
            db.info['skip_tenant_scope'] = True
            if case == 'wrong_pod':
                pod = models.Pod(tenant_id=p.tenant,name='Different pod'); db.add(pod); db.flush()
                db.get(models.Client,p.client).pod_id = pod.id
            else: db.get(models.Member,p.member).email = 'different@example.com'
            db.commit()
    result = p.context().json()
    assert result['available'] is False and 'metadata' not in result, result
    assert p.create([p.template]).status_code == 403
    assert p.counts() == (0,0)

def test_dynamic_new_client_setup(dynamic):
    p = dynamic
    p.row.update(ClientUserDefinedIdentifier='NEW001', ClientName='New synthetic client')
    result = p.context().json()
    assert result['available'] and result['metadata']['match'] == 'not_found'
    assert result['task_context']['setup_allowed'] and not result['task_context']['writable']
    assert p.counts() == (0,0)

def test_dynamic_other_tenant_cannot_use_mode(dynamic, monkeypatch):
    p = dynamic
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_DYNAMIC_PUBLIC_TENANTS', p.other_tenant)
    assert p.context().json()['reason'] == 'work_not_authorised'
    assert not p.calls


def test_dynamic_same_pod_and_pilot_member_gate(dynamic, monkeypatch):
    p = dynamic
    with database.SessionLocal() as db:
        db.info['skip_tenant_scope'] = True
        pod = models.Pod(tenant_id=p.tenant,name='Same pod'); db.add(pod); db.flush()
        db.get(models.Client,p.client).pod_id = pod.id
        db.get(models.Member,p.member).pod_id = pod.id
        db.commit()
    assert p.context().json()['available']
    p.calls.clear()
    monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ALLOWLIST', 'another:member')
    result = p.context().json()
    assert result['reason'] == 'not_authorised' and 'metadata' not in result
    assert not p.calls
