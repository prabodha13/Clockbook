"""Read-only metadata preview: no real network or production data."""
from datetime import datetime, timedelta
from types import SimpleNamespace
from fastapi.testclient import TestClient
import database, main, models
from test_single_active_instance import _seed_user


def test_approved_work_metadata(monkeypatch):
    db = database.SessionLocal()
    try:
        db.info['skip_tenant_scope'] = True
        tenant, user, member = _seed_user(db, 'pilotwork')
        other, other_user, other_member = _seed_user(db, 'pilotwork_other')
        now = datetime.utcnow()
        db.add_all([
            models.Session(tenant_id=tenant.id, token='pilot-work-token', user_id=user.id,
                           member_id=member.id, instance_id='pilot-work-instance', last_seen_at=now),
            models.Client(id='pilot-work-client', tenant_id=tenant.id, name='Synthetic Client', code='ABC001'),
            models.Client(id='pilot-work-other-client', tenant_id=other.id, name='Other Tenant', code='ABC001'),
        ])
        db.commit()
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ENABLED', '1')
        pair=f'{tenant.id}:{member.id}'
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ALLOWLIST', pair)
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_WORK_ALLOWLIST', pair+':TestWork123')
        # Capture the actual fixed request and avoid any network call.
        calls=[]
        payload={'WorkItemKey':'TestWork123','Title':'Synthetic bookkeeping','ClientName':'Synthetic Client',
                 'ClientUserDefinedIdentifier':'abc001','AssigneeEmailAddress':'not-returned@example.invalid',
                 'Description':'Must not be disclosed'}
        class MockClient:
            def __init__(self, **kwargs):
                assert kwargs['follow_redirects'] is False
                assert kwargs['timeout']==5.0
                assert kwargs['headers']=={'Authorization':'Bearer synthetic','AccessKey':'synthetic'}
            def __enter__(self): return self
            def __exit__(self,*args): pass
            def get(self,url):
                calls.append(url)
                return SimpleNamespace(status_code=200,json=lambda:payload.copy())
        # TestClient also uses httpx; patch only main's local module reference.
        import httpx
        monkeypatch.setattr(main,'httpx',SimpleNamespace(Client=MockClient,HTTPError=httpx.HTTPError))
        monkeypatch.setattr(main,'_karbon_headers',lambda session: {'Authorization':'Bearer synthetic','AccessKey':'synthetic'})
        client=TestClient(main.app)
        path='/api/auth/karbon-pilot-work'
        headers={'Authorization':'Bearer pilot-work-token','X-ClockBook-Instance':'pilot-work-instance'}
        assert client.post(path,json={'work_key':'TestWork123'}).status_code==401
        for bad in ('../../Users','TestWork123?x=1','', 'a'*129):
            assert client.post(path,headers=headers,json={'work_key':bad}).status_code==422
        assert client.post(path,headers=headers,json={'work_key':'TestWork123','tenant_id':other.id}).status_code==422
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ENABLED','0')
        assert client.post(path,headers=headers,json={'work_key':'TestWork123'}).json()['reason']=='pilot_disabled'
        monkeypatch.setenv('CLOCKBOOK_KARBON_PILOT_ENABLED','1')
        assert client.post(path,headers=headers,json={'work_key':'Unapproved'}).json()['reason']=='work_not_authorised'
        assert calls==[]
        result=client.post(path,headers=headers,json={'work_key':'TestWork123'})
        assert result.status_code==200
        assert result.headers['cache-control']=='no-store'
        assert result.json()=={'protocol':1,'available':True,'reason':'available','metadata':{
            'title':'Synthetic bookkeeping','client_code':'ABC001','karbon_client_name':'Synthetic Client',
            'match':'matched','clockbook_client_name':'Synthetic Client'}}
        assert calls==['https://api.karbonhq.com/v3/WorkItems/TestWork123']
        db.expire_all()
        assert db.get(models.Session,'pilot-work-token').last_seen_at==now
        assert db.query(models.TaskInstance).filter_by(tenant_id=tenant.id).count()==0
        assert db.query(models.Client).filter_by(tenant_id=tenant.id).count()==1
        payload['ClientName']='Different name'
        assert client.post(path,headers=headers,json={'work_key':'TestWork123'}).json()['metadata']['match']=='name_conflict'
        payload['WorkItemKey']='DifferentWork'
        assert client.post(path,headers=headers,json={'work_key':'TestWork123'}).json()['reason']=='karbon_invalid_response'
    finally:
        db.close()
