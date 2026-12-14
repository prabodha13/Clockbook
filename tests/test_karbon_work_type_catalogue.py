from types import SimpleNamespace
from unittest.mock import Mock
import pytest
from fastapi import HTTPException
import karbon_planning as kp
import main

@pytest.fixture
def setup(monkeypatch):
    monkeypatch.setattr(kp, '_work_type_cache', {})
    core = SimpleNamespace(_karbon_headers=lambda db: {}, _karbon_planner_credential_binding=lambda db: db)
    response = Mock()
    response.json.return_value = {'WorkTypes': [{'Name':'VAT'}, {'Name':'Bookkeeping'}]}
    get = Mock(return_value=response)
    monkeypatch.setattr(kp.httpx.Client, 'get', get)
    return core, response, get

def test_catalogue_cache_refresh_and_scope(setup):
    core, response, get = setup
    member = SimpleNamespace(tenant_id='a')
    assert kp.work_type_catalogue(core, 'binding', member, 'binding') == ['Bookkeeping','VAT']
    response.json.return_value = {'WorkTypes':[{'Name':'Payroll'}]}
    assert kp.work_type_catalogue(core, 'binding', member, 'binding') == ['Bookkeeping','VAT']
    assert get.call_count == 1
    assert kp.work_type_catalogue(core, 'binding', member, 'binding', True) == ['Payroll']
    assert kp.work_type_catalogue(core, 'binding', SimpleNamespace(tenant_id='b'), 'binding') == ['Payroll']
    assert kp.work_type_catalogue(core, 'new', member, 'new') == ['Payroll']
    assert get.call_count == 4

def test_invalid_catalogue_fails_closed(setup):
    core, response, get = setup
    response.json.return_value = {'WorkTypes':[{'Name':'VAT'}, {'Name':'vat'}]}
    with pytest.raises(HTTPException) as exc:
        kp.work_type_catalogue(core, 'binding', SimpleNamespace(tenant_id='a'), 'binding')
    assert exc.value.status_code == 502
    assert not kp._work_type_cache

def test_permission_checked_before_fetch(monkeypatch):
    def deny(*args):
        raise HTTPException(403)
    monkeypatch.setattr(main, '_require_delegated_admin_permission', deny)
    fetch = Mock()
    monkeypatch.setattr(kp, 'work_type_catalogue', fetch)
    with pytest.raises(HTTPException) as exc:
        main.get_karbon_work_types(False, SimpleNamespace(tenant_id='a'), None)
    assert exc.value.status_code == 403
    fetch.assert_not_called()
