"""Additional read-only metadata failure paths using synthetic records only."""
from datetime import datetime, timedelta
from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
import database, main, models
from test_single_active_instance import _seed_user


@pytest.mark.parametrize('case,expected',[
    ('missing_code','missing_code'),('unknown_code','not_found'),
    ('rate_limited','karbon_rate_limited'),('redirect','karbon_lookup_failed'),
    ('not_found_api','karbon_lookup_failed'),('stale','stale_heartbeat'),
    ('wrong_pair','work_not_authorised'),('revoked','session_binding'),
])
def test_lookup_fail_closed(monkeypatch,case,expected):
    db=database.SessionLocal()
    try:
        db.info['skip_tenant_scope']=True
        tenant,user,member=_seed_user(db,'meta_'+case)
        now=datetime.utcnow()
        token='metadata-'+case
        db.add(models.Session(tenant_id=tenant.id,token=token,user_id=user.id,member_id=member.id,
                              instance_id='test-instance',last_seen_at=now-timedelta(seconds=90) if case=='stale' else now))
        db.commit()
        pair=f'{tenant.id}:{member.id}'
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ENABLED','1')
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ALLOWLIST',pair)
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_WORK_ALLOWLIST',('another:employee' if case=='wrong_pair' else pair)+':WorkABC')
        row={'WorkItemKey':'WorkABC','Title':'Test','ClientName':'Synthetic','ClientUserDefinedIdentifier':None if case=='missing_code' else 'ABC'}
        calls=[]
        class Client:
            def __init__(self,**kwargs): pass
            def __enter__(self): return self
            def __exit__(self,*args): pass
            def get(self,url):
                calls.append(url)
                if case=='revoked':
                    with database.SessionLocal() as other:
                        other.delete(other.get(models.Session,token));other.commit()
                return SimpleNamespace(status_code={'rate_limited':429,'redirect':302,'not_found_api':404}.get(case,200),json=lambda:row)
        import httpx
        monkeypatch.setattr(main,'httpx',SimpleNamespace(Client=Client,HTTPError=httpx.HTTPError))
        monkeypatch.setattr(main,'_karbon_headers',lambda db:{})
        resp=TestClient(main.app).post('/api/auth/karbon-pilot-work',json={'work_key':'WorkABC'},headers={'Authorization':'Bearer '+token,'X-ClockBook-Instance':'test-instance'})
        assert resp.status_code==200
        data=resp.json()
        if case in ('missing_code','unknown_code'):
            assert data['metadata']['match']==expected
            assert data['metadata']['clockbook_client_name']==''
        else:
            assert data['reason']==expected
            assert 'metadata' not in data
        if case in ('stale','wrong_pair'): assert calls==[]
    finally:
        db.close()
