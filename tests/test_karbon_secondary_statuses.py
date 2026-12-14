from types import SimpleNamespace
import karbon_planning
from test_karbon_planner_combined import kp
from test_karbon_work_lifecycle import enable, STATUS

CATALOGUE = {'WorkStatuses': [
    {'Name':'ReadyToStart','Children':[{'Type':'Secondary','Name':'Request Records','WorkStatusKey':'a'}]},
    {'Name':'InProgress','Children':[{'Type':'Secondary','Name':'Review','WorkStatusKey':'b'}]},
    {'Name':'Waiting','Children':[{'Type':'Secondary','Name':'Waiting for client','WorkStatusKey':'c'}]},
    {'Name':'Completed','Children':[{'Type':'Secondary','Name':'Billed','WorkStatusKey':'d'}]},
    {'Name':'Planned','Children':[{'Type':'Secondary','Name':'Scheduled','WorkStatusKey':'e'}]}],
    'WorkTypes':[{'Name':'Bookkeeping','AvailableStatuses':{'Primary':['Ready To Start','Waiting','Completed','Planned'],'Secondary':['a','c','d','e']}},
                 {'Name':'Tax','AvailableStatuses':{'primary':['In Progress'],'secondary':['b']}}]}

def test_catalogue_respects_all_primary_groups_and_work_type_keys():
    data=karbon_planning.parse_status_catalogue(CATALOGUE)
    assert data['Bookkeeping']=={'Ready To Start':['Request Records'],'Waiting':['Waiting for client'],'Completed':['Billed'],'Planned':['Scheduled']}
    assert data['Tax']=={'In Progress':['Review']}

def install(kp, monkeypatch):
    enable(kp)
    original=karbon_planning.httpx.Client.get
    requests=[]
    def get(self,url,params=None,**kw):
        if url.endswith('/TenantSettings'):
            requests.append(url)
            return SimpleNamespace(status_code=200,raise_for_status=lambda:None,json=lambda:CATALOGUE)
        return original(self,url,params=params,**kw)
    calls=[]
    def patch(self,url,json):
        calls.append(json)
        kp.row.update(json)
        if 'SecondaryStatus' not in json: kp.row['SecondaryStatus']=None
        return SimpleNamespace(status_code=200,json=lambda:kp.row.copy())
    monkeypatch.setattr(karbon_planning.httpx.Client,'get',get)
    monkeypatch.setattr(karbon_planning.httpx.Client,'patch',patch,raising=False)
    return requests,calls

def update(kp,secondary,expected=None,primary='Ready To Start'):
    return kp.api.post(STATUS,headers=kp.headers,json={'work_key':kp.work,'status':primary,'secondary_status':secondary,'expected_status':'Ready To Start','expected_secondary':expected,'confirm_clear_secondary':secondary is None})

def test_secondary_only_update_and_cached_options(kp,monkeypatch):
    requests,calls=install(kp,monkeypatch)
    assert kp.preview().json()['status_catalogue']['Bookkeeping']['Ready To Start']==['Request Records']
    assert kp.preview().status_code==200 and len(requests)==1
    r=update(kp,'Request Records'); assert r.status_code==200,r.text
    assert r.json()['secondary_status']=='Request Records'
    assert calls==[{'PrimaryStatus':'Ready To Start','SecondaryStatus':'Request Records'}] and len(requests)==1
    assert update(kp,'Request Records',expected='stale').status_code==409
    assert len(calls)==1
    assert update(kp,None,expected='Request Records').status_code==200
    assert calls[-1]=={'PrimaryStatus':'Ready To Start'}

def test_wrong_work_type_secondary_rejected(kp,monkeypatch):
    _,calls=install(kp,monkeypatch)
    assert update(kp,'Review',primary='In Progress').status_code==422
    assert not calls

def test_unfiltered_comparison_keeps_normal_snapshot(kp):
    initial=kp.preview().json(); assert initial['diagnostics']['returned']==1
    kp.rows.append(dict(kp.row,WorkItemKey='completed1',PrimaryStatus='Completed'))
    path='/api/integrations/karbon/planner-preview?compare_statuses=true'
    data=kp.api.get(path,headers=kp.headers).json()
    assert data['diagnostics']['comparison_without_status_filter'] and data['diagnostics']['returned']==2
    assert data['diagnostics']['status_counts']['Completed']==1 and len(data['items'])==1
    assert kp.preview().json()['cached'] and kp.preview().json()['diagnostics']['returned']==1
    assert kp.api.get(path,headers=kp.foreign_headers).status_code==403
