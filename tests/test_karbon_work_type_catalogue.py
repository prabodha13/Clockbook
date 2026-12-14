from types import SimpleNamespace
from unittest.mock import Mock
import pytest
from fastapi import HTTPException
import karbon_planning as kp
import main

@pytest.fixture
def setup(monkeypatch):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    engine = create_engine('sqlite://')
    kp.models.TenantSetting.__table__.create(engine)
    session = sessionmaker(bind=engine)
    core = SimpleNamespace(_karbon_headers=lambda db: {}, _karbon_planner_credential_binding=lambda db: 'binding')
    response = Mock()
    response.json.return_value = {'WorkTypes': [{'Name':'VAT'}, {'Name':'Bookkeeping'}]}
    get = Mock(return_value=response)
    monkeypatch.setattr(kp.httpx.Client, 'get', get)
    yield core, response, get, session
    engine.dispose()


def test_catalogue_manual_refresh_and_scope(setup):
    core, response, get, session = setup
    member = SimpleNamespace(tenant_id='a')
    with session() as db:
        assert kp.work_type_catalogue(core, db, member, 'binding') == []
        get.assert_not_called()
        assert kp.work_type_catalogue(core, db, member, 'binding', True) == ['Bookkeeping','VAT']
    response.json.return_value = {'WorkTypes':[{'Name':'Payroll'}]}
    with session() as db:
        assert kp.work_type_catalogue(core, db, member, 'binding') == ['Bookkeeping','VAT']
        assert kp.work_type_catalogue(core, db, SimpleNamespace(tenant_id='b'), 'binding') == []
        assert kp.work_type_catalogue(core, db, member, 'new') == []
        assert get.call_count == 1
        assert kp.work_type_catalogue(core, db, member, 'binding', True) == ['Payroll']
        assert get.call_count == 2


def test_invalid_catalogue_preserves_saved_types(setup):
    core, response, get, session = setup
    member = SimpleNamespace(tenant_id='a')
    with session() as db:
        assert kp.work_type_catalogue(core, db, member, 'binding', True) == ['Bookkeeping','VAT']
        response.json.return_value = {'WorkTypes':[{'Name':'VAT'}, {'Name':'vat'}]}
        with pytest.raises(HTTPException) as exc:
            kp.work_type_catalogue(core, db, member, 'binding', True)
        assert exc.value.status_code == 502
    with session() as db:
        assert kp.work_type_catalogue(core, db, member, 'binding') == ['Bookkeeping','VAT']
        assert get.call_count == 2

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
