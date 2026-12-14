from types import SimpleNamespace
import database
import models
import karbon_planning
from test_karbon_planner_combined import kp
from test_karbon_work_lifecycle import enable, change

LINK='/api/integrations/karbon/planner-client-link'

def add(kp, **kwargs):
    return kp.api.post(LINK,headers=kp.headers,json={'work_key':kp.work,'create_new':True,**kwargs})

def test_add_with_verified_code_and_name(kp):
    kp.row.update(ClientName='New Karbon Client',ClientUserDefinedIdentifier=' new99 ')
    r=add(kp,client_code='ignored'); assert r.status_code==200,r.text
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        c=db.get(models.Client,r.json()['client_id']);assert c.name=='New Karbon Client' and c.code=='NEW99'
    assert kp.preview().json()['items'][0]['client_linked']
    assert add(kp).status_code==409

def test_add_missing_code(kp):
    kp.row.update(ClientName='New Karbon Client',ClientUserDefinedIdentifier=None)
    assert add(kp).status_code==400
    r=add(kp,client_code='new100');assert r.status_code==200,r.text
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        assert db.get(models.Client,r.json()['client_id']).code=='NEW100'

def test_add_duplicate_code_and_name(kp):
    assert add(kp).status_code==409
    kp.row['ClientUserDefinedIdentifier']='NEW101'
    assert add(kp).status_code==409
    kp.row.update(ClientName='New Karbon Client',ClientUserDefinedIdentifier=None)
    assert add(kp,client_code='ABC001').status_code==400
    assert kp.api.post(LINK,headers=kp.foreign_headers,json={'work_key':kp.work,'create_new':True,'client_code':'NEW101'}).status_code==403

def test_secondary_status_visible_on_sync_and_cache(kp):
    kp.row['SecondaryStatus']='Review'
    assert kp.preview().json()['items'][0]['secondary_status']=='Review'
    data=kp.preview().json();assert data['cached'] and data['items'][0]['secondary_status']=='Review'

def test_status_not_confirmed_if_readback_unchanged(kp,monkeypatch):
    enable(kp)
    monkeypatch.setattr(karbon_planning.httpx.Client,'patch',lambda *a,**k:SimpleNamespace(status_code=204),raising=False)
    r=change(kp);assert r.status_code==502,r.text
    with database.SessionLocal() as db:
        db.info['tenant_id']=kp.tenant
        assert not db.query(models.AuditEvent).filter_by(action='karbon_status_change').count()
