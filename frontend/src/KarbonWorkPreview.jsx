import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,Search} from 'lucide-react';
import {api,getToken} from './api.js';
import {deadlineStatus} from './workweekDates.js';
import {matchesKarbonFilters,karbonStatus,refreshDue} from './karbonWorkFilters.js';
import './karbonWorkPreview.css';
import {commonKarbonStatuses} from './karbonBulkStatuses.js';

const dateLabel=day=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${day}T12:00:00Z`));
const MAX_BATCH=10;
const GROUP_RENDER_BATCH=12;
const statusLabel=raw=>String(raw).replace(/\s/g,'').toLowerCase()==='completed'?'Completed':karbonStatus(raw);
export default function KarbonWorkPreview({today,query,onQueryChange,onBack,filters,setFilters,closedGroups,setClosedGroups,onUnavailable,clients=[],onImported=()=>{},onRefreshTasks=()=>{},renderTaskForm=null,onTourInfo}) {
  const [result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[lastLoaded,setLastLoaded]=useState(null),[showLinked,setShowLinked]=useState(false);
  const [linkRow,setLinkRow]=useState(null),[clientQuery,setClientQuery]=useState(''),[targetId,setTargetId]=useState(''),[linkBusy,setLinkBusy]=useState(false),[message,setMessage]=useState('');
  const [selected,setSelected]=useState([]),[destination,setDestination]=useState('available'),[day,setDay]=useState(today);
  const [selectionMode,setSelectionMode]=useState('plan'),[bulkTarget,setBulkTarget]=useState('');
  const [batch,setBatch]=useState(null),[context,setContext]=useState(null),[planBusy,setPlanBusy]=useState(false);
  const diagnosticsDialog=useRef(null),linkDialog=useRef(null);
  const [comparison,setComparison]=useState(null),[comparing,setComparing]=useState(false),[compareError,setCompareError]=useState('');
  async function compareStatuses(){
    if(lock.current||linkLock.current||planLock.current||!result?.diagnostics)return;
    lock.current=true;setComparing(true);setCompareError('');setComparison(null);const token=getToken();
    try{const data=await api.getKarbonPlannerPreview(true,true);if(live.current&&token===getToken()){if(!data.available||!data.diagnostics)throw new Error('Comparison unavailable');setComparison(data);}}catch(e){if(live.current&&token===getToken())setCompareError(e.message||'Comparison failed');}finally{lock.current=false;if(live.current&&token===getToken())setComparing(false);}
  }
  const [linkClients,setLinkClients]=useState(null),[clientLoading,setClientLoading]=useState(false),[clientLoadError,setClientLoadError]=useState('');
  const [newCode,setNewCode]=useState(''),[needsCode,setNeedsCode]=useState(false);
  const linkSequence=useRef(0);
  useEffect(()=>{const el=linkDialog.current;if(linkRow&&el&&!el.open)el.showModal();else if(!linkRow&&el?.open)el.close();},[linkRow]);
  useEffect(()=>{if(!linkRow)return;const token=getToken(),seq=++linkSequence.current;let active=true;
    setClientLoading(true);setClientLoadError('');
    api.getClients().then(data=>{if(active&&seq===linkSequence.current&&token===getToken())setLinkClients(Array.isArray(data)?data:[]);}).catch(()=>{if(active&&seq===linkSequence.current&&token===getToken())setClientLoadError('Could not refresh clients. Showing the existing client list.');}).finally(()=>{if(active&&seq===linkSequence.current&&token===getToken())setClientLoading(false);});
    return()=>{active=false;};
  },[linkRow]);
  const candidateClients=linkClients??clients;
  const normalizeClientSearch=value=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const searchWords=normalizeClientSearch(clientQuery).split(/\s+/).filter(Boolean);
  const matchingClients=candidateClients.filter(c=>{const hay=normalizeClientSearch(`${c.name} ${c.code||''}`);return searchWords.every(word=>hay.includes(word));}).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  const chosenClient=candidateClients.find(c=>String(c.id)===String(targetId));
  const [syncFailed,setSyncFailed]=useState(false),[clock,setClock]=useState(()=>Date.now());
  useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),60000);return()=>clearInterval(timer);},[]);
  const [online,setOnline]=useState(()=>navigator.onLine!==false);
  useEffect(()=>{const update=()=>setOnline(navigator.onLine!==false);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
  const refreshState=useRef({lastAttempt:0,lastSuccess:0,failures:0}),latest=useRef(null);
  const batchRef=useRef(null),linkLock=useRef(false),planLock=useRef(false),live=useRef(true),lock=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  function updateBatch(next){batchRef.current=next;setBatch(next);}
  const current=batch?.items[batch.index];
  const blocked=comparing||busy||linkBusy||planBusy||!!batch||!!linkRow;
  useEffect(()=>{onTourInfo?.({ready:!!result,allowStatus:result?.allow_status_changes===true,allowClose:result?.allow_submit_close===true,error:!result&&!busy?error:''});},[onTourInfo,result,busy,error]);
  const maySelect=row=>selectionMode==='status'&&result?.allow_status_changes?true:mayPlan(row);
  const mayPlan=row=>!!renderTaskForm&&!row.already_planned&&(row.client_linked||(!row.already_linked&&!!row.client_identity&&!!result?.diagnostics));
  async function load(force=false,automatic=false){
    if(lock.current||linkLock.current||planLock.current||batchRef.current||linkRow)return;
    lock.current=true;refreshState.current.lastAttempt=Date.now();setBusy(true);setError('');if(!automatic)setMessage('');
    const token=getToken();
    try{
      const data=await api.getKarbonPlannerPreview(force);
      if(!live.current||token!==getToken())return;
      if(!data?.available){
        if(data?.reason!=='karbon_lookup_failed'){setResult(null);setLastLoaded(null);setSelected([]);}
        refreshState.current.failures++;setSyncFailed(true);
        if(data?.reason==='disabled'){onUnavailable();return;}
        if(data?.reason==='not_authorised'){setError('Karbon work is not available for this session. Check your access or try again.');return;}
        setError(data?.reason==='identity_unverified'?'Your Karbon identity could not be verified. Ask an administrator to check your account.':'Karbon work could not be retrieved. Check the integration and try again.');return;
      }
      const stamp=data.fetched_at?new Date(data.fetched_at):new Date();
      refreshState.current.lastSuccess=Date.now();refreshState.current.failures=data.partial?refreshState.current.failures+1:0;
      setResult(data);setLastLoaded(stamp);setSyncFailed(false);setClock(Date.now());
      setSelected(old=>old.filter(k=>data.items.some(r=>r.work_key===k&&(selectionMode==='status'&&data.allow_status_changes||!r.already_planned&&(r.client_linked||(!r.already_linked&&r.client_identity&&data.diagnostics))))));
    }catch(e){if(live.current&&token===getToken()){refreshState.current.failures++;setSyncFailed(true);if(e.status===401||e.status===403){setResult(null);setLastLoaded(null);setSelected([]);}setError(e.status===429?'Please wait before refreshing again.':'Could not retrieve Karbon work. Previously loaded results, if any, may be out of date.');}}
    finally{lock.current=false;if(live.current&&token===getToken())setBusy(false);}
  }
  latest.current={load,blocked:blocked||!!linkRow,lastLoaded};
  useEffect(()=>{
    let active=true;
    const tick=(event)=>{
      if(!active||document.visibilityState==='hidden'||navigator.onLine===false||latest.current.blocked)return;
      const state=refreshState.current;
      if(refreshDue(state,event?.type))latest.current.load(false,true);
    };
    tick();
    document.addEventListener('visibilitychange',tick);window.addEventListener('online',tick);
    return()=>{active=false;document.removeEventListener('visibilitychange',tick);window.removeEventListener('online',tick);};
  },[]);
  async function returnWork(row){
    if(blocked||lock.current||planLock.current||linkLock.current)return;
    if(!window.confirm(`Return ${row.title} to Karbon work? Unstarted imported tasks will be removed from Planner. The original Karbon work and client link remain unchanged.`))return;
    lock.current=true;setBusy(true);setError('');setMessage('');const token=getToken();
    try{await api.returnKarbonPlannerWork(row.work_key);
      if(live.current&&token===getToken()){setResult(old=>({...old,items:old.items.map(r=>r.work_key===row.work_key?{...r,already_planned:false,already_linked:false}:r)}));setSelected(old=>old.filter(k=>k!==row.work_key));setMessage('Work returned to Karbon work.');try{await onRefreshTasks();}catch(_){setError('Work returned, but Planner refresh failed. Refresh Planner before continuing.');}}}
    catch(e){if(live.current&&token===getToken())setError(e.message||'Return could not be confirmed. Sync before retrying.');}
    finally{lock.current=false;if(live.current&&token===getToken())setBusy(false);}
  }
  async function changeStatus(row,target,retry=false,secondary=null){
    if(blocked||lock.current||planLock.current||linkLock.current||!(retry?result?.allow_submit_close:result?.allow_status_changes))return;
    if(!window.confirm(`Change ${row.title} to ${target}${secondary?` / ${secondary}`:''} in Karbon?${!secondary&&row.secondary_status?' This may clear the existing secondary status.':''}`))return;
    lock.current=true;setBusy(true);setError('');setMessage('');const token=getToken();
    try{const updated=retry?await api.retryKarbonClosure(row.work_key):await api.changeKarbonStatus({work_key:row.work_key,status:target,expected_status:row.status,expected_secondary:row.secondary_status??null,secondary_status:secondary,confirm_clear_secondary:!secondary});
      if(live.current&&token===getToken()){setResult(old=>({...old,items:updated.status==='Completed'?old.items.filter(r=>r.work_key!==row.work_key):old.items.map(r=>r.work_key===row.work_key?{...r,status:updated.status,secondary_status:updated.secondary_status??null}:r)}));setSelected(old=>old.filter(k=>k!==row.work_key));setMessage('Karbon status updated.');}}
    catch(e){if(live.current&&token===getToken())setError(e.message||'Karbon status change failed; sync before retrying.');}
    finally{lock.current=false;if(live.current&&token===getToken())setBusy(false);}
  }
  function changeFilter(key,value){setFilters(old=>({...old,[key]:value}));}
  function openLink(row){setLinkRow(row);setNewCode('');setNeedsCode(false);setClientQuery('');setTargetId('');setLinkClients(null);setClientLoadError('');setError('');}
  async function saveLink(createNew=false){
    if(!linkRow||linkLock.current||lock.current||planLock.current)return;
    const target=chosenClient;
    if(createNew){
      if(clientLoading||clientLoadError)return;
      if(!linkRow.client_code&&!newCode.trim()){setNeedsCode(true);return;}
      if(!window.confirm(`Create and link "${linkRow.client_name}" with code "${linkRow.client_code||newCode.trim()}"? Check that the client does not already exist.`))return;
    }else{
      if(!targetId||!target)return;
      if(!window.confirm(`Link Karbon client "${linkRow.client_name}" permanently to ClockBook client "${target.name}"? Existing tasks and recorded time will not change.`))return;
    }
    const linkedRow=linkRow, active=batchRef.current;
    linkLock.current=true;setLinkBusy(true);setError('');setMessage('');const token=getToken();
    let next=null;
    try{
      const linked=await api.linkKarbonPlannerClient({work_key:linkedRow.work_key,...(createNew?{create_new:true,client_code:newCode.trim()||null}:{client_id:targetId}),client_identity:linkedRow.client_identity});
      if(!live.current||token!==getToken())return;
      const apply=r=>r.client_identity===linked.client_identity&&(!r.client_linked||r.client_id===linked.client_id)?{...r,client_id:linked.client_id,client_name:linked.client_name,client_linked:true}:r;
      setResult(old=>old?{...old,items:old.items.map(apply)}:old);
      setLinkRow(null);setMessage('Client link saved. It applies to other work for the same Karbon client. Diagnostics describe the last retrieval.');
      if(active&&batchRef.current===active){next={...active,items:active.items.map(apply)};updateBatch(next);}
    }catch(e){if(live.current&&token===getToken())setError(e.message||'Could not link client.');}
    finally{linkLock.current=false;if(live.current&&token===getToken())setLinkBusy(false);}
    if(next&&live.current&&token===getToken())prepare(next);
  }
  async function prepare(active){
    if(!active||batchRef.current!==active||planLock.current||linkLock.current)return;
    const row=active.items[active.index];
    setContext(null);setError('');setLinkRow(null);
    if(!row.client_linked){openLink(row);return;}
    planLock.current=true;setPlanBusy(true);const token=getToken();
    try{
      const data=await api.getKarbonPlannerTaskContext(row.work_key);
      if(!live.current||token!==getToken()||batchRef.current!==active)return;
      if(data.client_id!==row.client_id)throw new Error('Client mapping changed. Refresh Karbon work before planning.');
      setContext({...data,work_key:row.work_key});
    }catch(e){if(live.current&&token===getToken()&&batchRef.current===active)setError(e.message||'Could not verify the work item.');}
    finally{planLock.current=false;if(live.current&&token===getToken())setPlanBusy(false);}
  }
  function advance(active,imported){
    if(batchRef.current!==active)return;
    const next={...active,index:active.index+1,imported:active.imported+(imported?1:0)};
    setContext(null);setLinkRow(null);setError('');
    if(next.index>=next.items.length){updateBatch(null);setMessage(`${next.imported} of ${next.items.length} work items added to Planner. ${next.items.length-next.imported?`${next.items.length-next.imported} skipped. `:''}Open the weekly board to see them. Scheduled imports also appear in Work Radar.`);return;}
    updateBatch(next);prepare(next);
  }
  function cancelBatch(){
    if(planLock.current||linkLock.current)return;
    const active=batchRef.current;
    if(active&&!window.confirm('Stop planning the remaining work? Any already imported work and saved client links will be retained.'))return;
    updateBatch(null);setContext(null);setLinkRow(null);setError('');
    if(active)setMessage(`${active.imported} work item(s) added before stopping. Remaining work has not been imported.`);
  }
  function skipCurrent(){if(batchRef.current&&!planLock.current&&!linkLock.current)advance(batchRef.current,false);}
  async function submitCurrent(payloads,reuseExisting){
    const active=batchRef.current,ctx=context;
    if(!active||!ctx||ctx.work_key!==active.items[active.index]?.work_key||planLock.current||linkLock.current)throw new Error('Reopen the work item before planning.');
    if(active.day&&ctx.deadline_date&&active.day>ctx.deadline_date&&!window.confirm(`This work would be planned after its Karbon deadline (${dateLabel(ctx.deadline_date)}). Continue?`))throw new Error('Planning cancelled. Choose another destination or skip this work item.');
    const token=getToken();planLock.current=true;setPlanBusy(true);setError('');let saved=false;
    try{
      const created=await api.importKarbonPlannerWork({work_key:ctx.work_key,execution_date:active.day,expected_client_id:ctx.client_id,expected_deadline:ctx.deadline_date??null,tasks:payloads,reuse_existing:reuseExisting});
      if(token!==getToken())return;
      onImported(created);
      if(!live.current||batchRef.current!==active)return;
      setResult(old=>old?{...old,items:old.items.map(r=>r.work_key===ctx.work_key?{...r,already_planned:true,already_linked:true}:r)}:old);
      setSelected(old=>old.filter(k=>k!==ctx.work_key));saved=true;
    }catch(e){
      if(token===getToken()&&(e.code==='REQUEST_TIMEOUT'||!e.status)){
        // Do not blindly retry an uncertain commit. The backend reservation prevents duplicates.
        try{await onRefreshTasks();}catch(_){}
        throw new Error('Could not confirm the import. Stop this batch and reload Karbon work before retrying.');
      }
      throw e;
    }finally{planLock.current=false;if(live.current&&token===getToken())setPlanBusy(false);}
    if(saved&&live.current&&token===getToken())advance(active,true);
  }
  const baseRows=useMemo(()=>(result?.items||[]).filter(r=>showLinked||(!r.already_linked&&!r.already_planned)),[result,showLinked]);
  const statuses=['All work','Ready to Start','In Progress','Waiting','Planned'];
  const counts=useMemo(()=>Object.fromEntries(statuses.map(v=>[v,v==='All work'?baseRows.length:baseRows.filter(r=>karbonStatus(r.status)===v).length])),[baseRows]);
  const types=useMemo(()=>[...new Set(baseRows.map(r=>r.work_type||'').filter(Boolean))].sort((a,b)=>a.localeCompare(b)),[baseRows]);
  const rows=useMemo(()=>baseRows.filter(r=>matchesKarbonFilters(r,filters,today,query)).sort((a,b)=>(a.deadline_date||"9999-12-31").localeCompare(b.deadline_date||"9999-12-31")||String(a.title).localeCompare(String(b.title))||String(a.work_key).localeCompare(String(b.work_key))),[baseRows,filters,today,query]);
  const groupKey=row=>row.client_id?`linked:${row.client_id}`:`unlinked:${row.client_identity||JSON.stringify([row.client_code,row.client_name])}`;
  const groups=useMemo(()=>{
    const g=new Map();for(const row of rows){const key=groupKey(row);if(!g.has(key))g.set(key,[]);g.get(key).push(row);}return [...g.values()];
  },[rows]);
  // Only presentation is incremental; selection and filters use the full dataset.
  const [renderGroupCount,setRenderGroupCount]=useState(GROUP_RENDER_BATCH);
  const listRef=useRef(null),moreRef=useRef(null);
  const hasMoreGroups=groups.length>renderGroupCount;
  useEffect(()=>{
    setRenderGroupCount(GROUP_RENDER_BATCH);
    if(listRef.current)listRef.current.scrollTop=0;
  },[query,filters.status,filters.deadline,filters.type,filters.start,filters.mapping,showLinked]);
  useEffect(()=>{
    if(!hasMoreGroups||!listRef.current||!moreRef.current||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting))setRenderGroupCount(count=>Math.min(count+GROUP_RENDER_BATCH,groups.length));
    },{root:listRef.current,rootMargin:'0px 0px 240px 0px'});
    observer.observe(moreRef.current);
    return()=>observer.disconnect();
  },[hasMoreGroups,renderGroupCount,groups.length]);
  const displayedRows=groups.flat();
  const visibleSelected=displayedRows.filter(r=>selected.includes(r.work_key)&&maySelect(r));
  const bulkOptions=commonKarbonStatuses(visibleSelected,result?.status_catalogue);
  const validBulkTarget=bulkOptions.some(option=>option.value===bulkTarget);
  useEffect(()=>{if(result&&!result.allow_status_changes&&selectionMode==='status'){setSelectionMode('plan');setSelected([]);setBulkTarget('');}},[result?.allow_status_changes,selectionMode]);
  function switchSelectionMode(mode){setSelectionMode(mode);setSelected([]);setBulkTarget('');}
  async function updateSelectedStatuses(){
    if(blocked||lock.current||planLock.current||linkLock.current||selectionMode!=='status'||!result?.allow_status_changes||!validBulkTarget||!visibleSelected.length)return;
    const chosen=visibleSelected.slice(0,MAX_BATCH),[target,secondary]=JSON.parse(bulkTarget);
    if(!window.confirm(`Update ${chosen.length} Karbon work item(s) to ${target}${secondary?` / ${secondary}`:''}?${!secondary?' Existing secondary statuses may be cleared.':''}\n\n${chosen.map(r=>`${r.client_name}: ${r.title}`).join('\n')}`))return;
    lock.current=true;setBusy(true);setError('');setMessage('');const token=getToken();
    const failures=[];let succeeded=0;
    try{
      for(const row of chosen){
        if(!live.current||token!==getToken())break;
        try{
          const updated=await api.changeKarbonStatus({work_key:row.work_key,status:target,expected_status:row.status,expected_secondary:row.secondary_status??null,secondary_status:secondary,confirm_clear_secondary:!secondary});
          if(!live.current||token!==getToken())break;
          setResult(old=>old?{...old,items:updated.status==='Completed'?old.items.filter(r=>r.work_key!==row.work_key):old.items.map(r=>r.work_key===row.work_key?{...r,status:updated.status,secondary_status:updated.secondary_status??null}:r)}:old);
          setSelected(old=>old.filter(k=>k!==row.work_key));succeeded++;
        }catch(e){
          failures.push(`${row.title}: ${e.message||'Update not confirmed'}`);
          // Stop on access loss, rate limit or uncertain network failure. Never retry automatically.
          if(!e.status||[401,403,429,502,503,504].includes(e.status))break;
        }
      }
      if(live.current&&token===getToken()){
        setMessage(`${succeeded} of ${chosen.length} Karbon status updates confirmed.`);
        if(failures.length)setError(`${failures.join(' | ')}. ${chosen.length-succeeded-failures.length} not attempted. Sync before retrying.`);
      }
    }finally{lock.current=false;if(live.current&&token===getToken())setBusy(false);}
  }

  function toggle(row){if(blocked||!maySelect(row))return;setSelected(old=>old.includes(row.work_key)?old.filter(k=>k!==row.work_key):old.length<MAX_BATCH?[...old,row.work_key]:old);}
  function selectVisible(){setSelected(displayedRows.filter(maySelect).slice(0,MAX_BATCH).map(r=>r.work_key));}
  function begin(){
    if(blocked||selectionMode!=='plan'||!visibleSelected.length||!renderTaskForm)return;
    const chosenDay=destination==='available'?null:day;
    if(destination!=='available'&&(!chosenDay||chosenDay<today))return;
    const active={items:visibleSelected.slice(0,MAX_BATCH),index:0,imported:0,day:chosenDay};
    setMessage('');setLinkRow(null);updateBatch(active);prepare(active);
  }
  const queuedCount=context?.mapped_tasks?.filter(t=>t.status==='todo').length||0;
  const planLabel=batch?.day?dateLabel(batch.day):'Available work';
  const age=lastLoaded?Math.max(0,Math.floor((clock-lastLoaded.getTime())/60000)):null;
  const fresh=age!==null&&age<5;
  const syncLabel=busy?'Syncing…':!online?'Offline':syncFailed?'Sync failed':result?.partial?'Partial sync':lastLoaded?(fresh?'Synced':'Not recently synced'):'Not synced';
  const ageLabel=age===null?'':age<1?'Just now':age===1?'1 minute ago':age<60?`${age} minutes ago`:`${Math.floor(age/60)}h ${age%60}m ago`;
  return <section className="ww-lane ww-planned-list kw-compact"><div className="kw-header"><div className="kw-heading"><button type="button" className="cb-btn cb-btn-sm kw-back" onClick={onBack} disabled={blocked||!!linkRow}><ArrowLeft size={15}/> Back to Planner</button><h1>Karbon work</h1></div><div className="ww-search kw-search"><Search size={15}/><input aria-label="Search Karbon work" placeholder="Search client or task" value={query} onChange={e=>onQueryChange(e.target.value)}/></div><div className="kw-sync"><span role="status" className={`kw-sync-state ${!busy&&online&&!syncFailed&&!result?.partial&&fresh?'kw-sync-ok':!busy&&(syncFailed||result?.partial||!fresh)?'kw-sync-warn':''}`}>{syncLabel}</span>{lastLoaded&&<small title={lastLoaded.toLocaleString()}>Last synced {ageLabel}{result?.cached?' · cached':''}</small>}<button type="button" className="cb-btn cb-btn-sm" onClick={()=>load(true)} disabled={blocked||!!linkRow||!online}>{busy?'Syncing…':'Sync now'}</button>{result?.diagnostics&&<button type="button" className="cb-btn cb-btn-sm" onClick={()=>diagnosticsDialog.current?.showModal()}>Diagnostics</button>}</div></div>
    {result&&<div className="kw-filters">
      <div className="kw-status" role="group" aria-label="Karbon status">{statuses.map(v=><button key={v} type="button" className={`cb-btn kw-status-card ${filters.status===v?'cb-btn-primary':''}`} aria-pressed={filters.status===v} disabled={blocked} onClick={()=>changeFilter('status',v)}><strong>{counts[v]}</strong><span>{v}</span></button>)}</div>
      <div className="kw-unified-toolbar"><div className="kw-filter-row">{[
        ['deadline','Deadline',[['all','All deadlines'],['overdue','Overdue'],['today','Due today'],['tomorrow','Due tomorrow'],['week','Due this week'],['next','Due next week'],['future','Future deadlines'],['none','No deadline']]],
        ['type','Work type',[['all','All work types'],...types.map(t=>[`type:${t}`,t]),['none','Unspecified']]],
        ['start','Start date',[['all','All start dates'],['current','Current work'],['upcoming','Upcoming work']]],
        ['mapping','Client mapping',[['all','All clients'],['linked','Linked clients'],['unlinked','Unlinked clients']]]
      ].map(([key,label,opts])=><label key={key}>{label}<select className="ww-input" aria-label={label} value={filters[key]} disabled={blocked} onChange={e=>changeFilter(key,e.target.value)}>{opts.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>)}
      <button type="button" className="cb-btn cb-btn-sm" disabled={blocked} onClick={()=>setFilters({status:'All work',deadline:'all',type:'all',start:'all',mapping:'all'})}>Clear filters</button></div>

    <div className="ww-bulk kw-planning-controls"><button type="button" className="cb-btn cb-btn-sm kw-select-first" disabled={blocked||!rows.some(maySelect)} onClick={selectVisible}>Select first {MAX_BATCH}</button><button type="button" className="cb-btn cb-btn-sm kw-deselect" disabled={blocked||!selected.length} onClick={()=>setSelected([])}>Deselect all</button><strong className="kw-selection-count" title={selected.length>visibleSelected.length?`${selected.length-visibleSelected.length} selected items hidden by filters; only visible selections will be processed.`:undefined}>{visibleSelected.length} of {MAX_BATCH} selected</strong>{result.allow_status_changes&&<select className="ww-input kw-action-mode" aria-label="Bulk action: plan or change status" title="Choose Plan work or Bulk status / close" value={selectionMode} disabled={blocked} onChange={e=>switchSelectionMode(e.target.value)}><option value="plan">Plan work</option><option value="status">Bulk status / close</option></select>}{selectionMode==='status'?<><select className="ww-input" aria-label="Bulk Karbon status" title={validBulkTarget?bulkOptions.find(option=>option.value===bulkTarget)?.label:!result.status_catalogue?"Status catalogue unavailable. Sync Karbon work before retrying.":"Only statuses shared by all selected work types"} value={validBulkTarget?bulkTarget:''} disabled={blocked||!bulkOptions.length} onChange={e=>setBulkTarget(e.target.value)}><option value="">{visibleSelected.length&&!bulkOptions.length?'No common statuses':'Select status'}</option>{bulkOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select><button type="button" className="cb-btn cb-btn-primary kw-plan-button" title="Update selected Karbon statuses" disabled={blocked||!result.allow_status_changes||!validBulkTarget} onClick={updateSelectedStatuses}>Update statuses</button></>:<><select className="ww-input" aria-label="Planning destination" value={destination} disabled={blocked} onChange={e=>setDestination(e.target.value)}><option value="available">Available work</option><option value="date">Choose date</option></select>{destination==='date'&&<input className="ww-input" type="date" aria-label="Plan date" min={today} value={day} onChange={e=>setDay(e.target.value)} disabled={blocked}/>}<button type="button" className="cb-btn cb-btn-primary kw-plan-button" disabled={blocked||!visibleSelected.length||(destination==='date'&&(!day||day<today))} onClick={begin}>Plan selected work</button></>}</div><div className="kw-group-controls"><button type="button" className="cb-btn cb-btn-sm" disabled={blocked} onClick={()=>setClosedGroups(old=>({...old,...Object.fromEntries(groups.map(g=>[groupKey(g[0]),false]))}))}>Expand all</button><button type="button" className="cb-btn cb-btn-sm" disabled={blocked} onClick={()=>setClosedGroups(old=>({...old,...Object.fromEntries(groups.map(g=>[groupKey(g[0]),true]))}))}>Collapse all</button></div></div><div className="kw-secondary-toolbar"><label className="ww-weekends" title="Include work already linked to ClockBook, including imported work"><input type="checkbox" checked={showLinked} disabled={blocked} onChange={e=>{setShowLinked(e.target.checked);setSelected([]);}}/> Include imported or linked work</label></div></div>}
    {message&&<div role="status" className="cb-hint">{message}</div>}
    {batch&&!linkRow&&(!context||context.reuse_existing)&&<div className="cb-overlay"><div className="cb-modal kw-plan-stage" role="dialog" aria-modal="true" aria-label="Plan Karbon work"><div className="cb-modal-head"><div className="cb-modal-title">Plan Karbon work</div><button type="button" className="cb-btn cb-btn-sm" disabled={planBusy||linkBusy} onClick={cancelBatch}>Close</button></div><div className="cb-modal-body"><div className="kw-plan-progress"><strong>Work item {batch.index+1} of {batch.items.length}</strong><span>{planLabel}</span></div><progress className="kw-plan-progress-bar" value={batch.index+1} max={batch.items.length}/><div className="kw-plan-summary"><strong>{current?.title}</strong><small>{batch.imported} already added</small></div>{error&&<div className="ww-error" role="alert">{error}</div>}{planBusy&&<p role="status">Verifying or saving work…</p>}{context?.reuse_existing&&<><strong>{queuedCount} existing queued task(s) found</strong><p className="cb-hint">Reuse these tasks instead of creating duplicates. Running, paused and completed tasks are retained unchanged.</p></>}</div><div className="cb-modal-foot"><button type="button" className="cb-btn cb-btn-ghost" disabled={planBusy||linkBusy} onClick={cancelBatch}>{batch.items.length>1?'Stop batch':'Cancel'}</button>{batch.items.length>1&&<button type="button" className="cb-btn cb-btn-ghost" disabled={planBusy||linkBusy} onClick={skipCurrent}>Skip work item</button>}{!context&&!planBusy&&<button type="button" className="cb-btn cb-btn-primary" onClick={()=>prepare(batch)}>Retry verification</button>}{context?.reuse_existing&&<button type="button" className="cb-btn cb-btn-primary" disabled={planBusy||!queuedCount} onClick={()=>submitCurrent([],true).catch(e=>{if(live.current)setError(e.message||'Could not plan existing work.');})}>Plan existing tasks</button>}</div></div></div>}

    {linkRow&&<dialog ref={linkDialog} className="kw-link-dialog" aria-labelledby="kw-link-title" onCancel={e=>{e.preventDefault();if(!linkBusy){if(batch)skipCurrent();else setLinkRow(null);}}}>
      <header className="kw-link-dialog-header"><div><strong id="kw-link-title">Link Karbon client</strong><small>Choose the corresponding existing ClockBook client.</small></div><button type="button" className="cb-btn cb-btn-sm" aria-label="Close client linking" disabled={linkBusy} onClick={()=>batch?skipCurrent():setLinkRow(null)}>Close</button></header>
      <div className="kw-link-dialog-body">{batch&&<div className="kw-plan-progress"><strong>Work item {batch.index+1} of {batch.items.length}</strong><span>{planLabel}</span></div>}<div className="kw-link-source"><small>Karbon client</small><strong>{linkRow.client_name}</strong></div>
        <label htmlFor="kw-client-search">ClockBook client</label><input id="kw-client-search" className="cb-input" placeholder="Search by client name or code…" value={clientQuery} autoFocus disabled={linkBusy} onChange={e=>{setClientQuery(e.target.value);setTargetId('');}}/>
        <small className="kw-link-result-status" role="status">{clientLoading?'Refreshing client list…':clientLoadError||`${matchingClients.length} matching ${matchingClients.length===1?'client':'clients'}`}</small>
        <div className="kw-link-results" role="group" aria-label="Matching ClockBook clients">{matchingClients.map(c=><label key={c.id} className={`kw-link-option ${String(c.id)===String(targetId)?'kw-link-option-selected':''}`}><input type="radio" name="kw-client-choice" value={c.id} checked={String(c.id)===String(targetId)} disabled={linkBusy} onChange={()=>setTargetId(String(c.id))}/><span>{c.name}{c.code&&<small>{c.code}</small>}</span></label>)}{!matchingClients.length&&!clientLoading&&<div className="ww-empty">No matching clients. Try a shorter name or client code.</div>}</div>
        {needsCode&&<div className="kw-add-code"><label htmlFor="kw-new-code">Client code (required)</label><input id="kw-new-code" className="cb-input" value={newCode} maxLength={256} onChange={e=>setNewCode(e.target.value)} disabled={linkBusy}/></div>}<small>This link applies to all existing and future work for the same Karbon client. Existing tasks and recorded time will not change.</small>{error&&<div className="ww-error" role="alert">{error}</div>}
      </div><footer className="kw-link-dialog-footer"><button type="button" className="cb-btn kw-add-link" disabled={linkBusy||clientLoading||!!clientLoadError||(needsCode&&!newCode.trim())} onClick={()=>saveLink(true)}>Add &amp; Link Client</button><button type="button" className="cb-btn" disabled={linkBusy} onClick={()=>batch?skipCurrent():setLinkRow(null)}>{batch?'Skip this work':'Cancel'}</button><button type="button" className="cb-btn cb-btn-primary" disabled={linkBusy||!chosenClient} onClick={()=>saveLink(false)}>{linkBusy?'Saving…':'Confirm client link'}</button></footer>
    </dialog>}
    {error&&!linkRow&&!batch&&<div className="ww-error" role="alert">{error}</div>}
    {result?.partial&&<div className="ww-error" role="status">Retrieval reached its safety limit. Results are incomplete; more items may exist in Karbon.</div>}
    {result?.diagnostics&&<dialog ref={diagnosticsDialog} className="kw-diagnostics" aria-labelledby="kw-diagnostics-title" onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.close();}}><div className="kw-diagnostics-header"><strong id="kw-diagnostics-title">Retrieval diagnostics (administrator only)</strong><button type="button" className="cb-btn cb-btn-sm" onClick={()=>diagnosticsDialog.current?.close()}>Close</button></div><div className="kw-diagnostics-body"><small>Counts cover fetched pages only. Client matching issues may include visible unmatched work; excluded work details are not shown.</small><dl style={{display:'grid',gridTemplateColumns:'minmax(180px, 1fr) auto',gap:'4px 16px',maxWidth:560}}>{Object.entries({returned:'Returned by Karbon',pages:'Pages fetched',assignment_mismatch:'Assignee mismatch',status_excluded:'Status excluded',missing_or_invalid_fields:'Missing or invalid required fields',client_not_found:'Client code missing or not found',client_ambiguous:'Ambiguous client code',client_access_excluded:'Client access excluded',client_name_conflict:'Client name conflict',duplicates:'Duplicate work keys',eligible:'Visible work items',matched:'Matched clients (work items)',unmatched_visible:'Visible unmatched work',unmatched_scope_excluded:'Unmatched work withheld for access scope',already_linked:'Already linked (of eligible)',eligible_without_deadline:'No deadline or due date (of eligible)',due_date_fallback:'Due date used (of eligible)'}).map(([key,label])=><div key={key} style={{display:'contents'}}><dt>{label}</dt><dd style={{margin:0}}>{result.diagnostics[key]??0}</dd></div>)}</dl><strong>Returned primary statuses</strong><dl>{Object.entries(result.diagnostics.status_counts||{}).map(([status,count])=><div key={status}><dt>{status}</dt><dd>{count}</dd></div>)}</dl><small>Retrieval incomplete: {result.partial?'Yes':'No'}</small><h4>Visible secondary statuses</h4><dl>{Object.entries(result.diagnostics.visible_secondary_counts||{}).map(([label,count])=><div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl><button type="button" className="cb-btn cb-btn-sm" disabled={blocked} onClick={compareStatuses}>{comparing?'Comparing…':'Compare without status filter'}</button>{compareError&&<p role="alert">{compareError}</p>}{comparison&&<div><p>Read-only comparison: {comparison.partial?'incomplete (safety limit reached)':'complete'} · {comparison.diagnostics.returned} fetched · {comparison.items.length} eligible.</p><dl>{Object.entries(comparison.diagnostics.status_counts||{}).map(([label,count])=><div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl><h4>Eligible status counts: normal / comparison</h4>{['Planned','Ready to Start','In Progress','Waiting'].map(label=><p key={label}>{label}: {result.items.filter(r=>karbonStatus(r.status)===label).length} / {comparison.items.filter(r=>karbonStatus(r.status)===label).length}</p>)}</div>}</div></dialog>}
    <div className="ww-lane-body" ref={listRef}>
    {!result&&busy&&<div className="cb-skeleton-list" role="status" aria-label="Loading Karbon work">{Array.from({length:5},(_,i)=><div className="cb-skeleton-row" key={i}><div className="cb-skeleton-main"><div className="cb-skeleton-bar cb-skeleton-title"/><div className="cb-skeleton-bar cb-skeleton-meta"/></div><div className="cb-skeleton-bar cb-skeleton-action"/></div>)}</div>}
    {!result&&!busy&&!error&&<div className="ww-empty">Assigned Karbon work will load automatically when you are online.</div>}{result&&<div className="kw-list-heading"><small>{rows.length} work items shown</small>{result.allow_status_changes&&<span>Karbon status</span>}</div>}{result&&!rows.length&&<div className="ww-empty">No matching work items.</div>}
    {groups.slice(0,renderGroupCount).map(group=>{const unlinked=group.filter(r=>!r.client_linked);const linkable=unlinked.find(r=>result?.diagnostics&&r.client_identity&&!r.already_linked);return <details className="ww-client" key={groupKey(group[0])} open={!closedGroups[groupKey(group[0])]}><summary onClick={e=>{e.preventDefault();const k=groupKey(group[0]);setClosedGroups(old=>({...old,[k]:!old[k]}));}}><span>{group[0].client_name}</span><small>{group.length} work {group.length===1?'item':'items'}</small><span className="kw-client-mapping">{unlinked.length?<><span className="kw-client-unlinked" title="Client mapping required before planning">{unlinked.length===group.length?'Not linked':'Partially linked'}</span>{linkable&&<button type="button" className="cb-btn cb-btn-sm kw-link-client" disabled={blocked} onClick={e=>{e.preventDefault();e.stopPropagation();openLink(linkable);}}>Link client</button>}</>:<span className="kw-client-linked">Linked</span>}</span></summary>{group.map(row=>{const status=row.deadline_date?deadlineStatus(row.deadline_date,today,null):{};return <div key={row.work_key} className={`ww-work ${status.overdue?'ww-work-late kw-deadline-late':status.soon?'ww-work-soon kw-deadline-soon':''}`} style={{padding:8}}><div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}><label style={{display:'flex',gap:8,alignItems:'center',flex:'1 1 260px',minWidth:0}}><input type="checkbox" aria-label={`Select ${row.title}`} checked={selected.includes(row.work_key)} disabled={blocked||!maySelect(row)||(!selected.includes(row.work_key)&&selected.length>=MAX_BATCH)} onChange={()=>toggle(row)}/><strong>{row.title}</strong></label>{result?.allow_status_changes&&<select aria-label={`Change status for ${row.title}`} className="cb-input kw-status-select" title={row.secondary_status||statusLabel(row.status)} style={{width:220,flex:'0 0 220px'}} value={JSON.stringify([statusLabel(row.status),row.secondary_status??null])} disabled={blocked} onChange={e=>{const [primary,secondary]=JSON.parse(e.target.value);changeStatus(row,primary,false,secondary);}}>{(() => {const catalogue=result.status_catalogue?.[row.work_type];const current=JSON.stringify([statusLabel(row.status),row.secondary_status??null]);const groups=Object.entries(catalogue??Object.fromEntries(['Ready to Start','In Progress','Waiting','Planned','Completed'].map(v=>[v,[]])));const hasCurrent=groups.some(([primary,children])=>statusLabel(primary)===statusLabel(row.status)&&(row.secondary_status?children.includes(row.secondary_status):true));return <>{!hasCurrent&&<option value={current} disabled>{row.secondary_status||row.status} (current)</option>}{groups.map(([primary,children])=><optgroup key={primary} label={statusLabel(primary)}><option value={JSON.stringify([statusLabel(primary),null])}>{statusLabel(primary)}</option>{children.map(child=><option key={child} value={JSON.stringify([statusLabel(primary),child])}>{child}</option>)}</optgroup>)}</>;})()}</select>}{row.already_planned&&<button type="button" className="cb-btn cb-btn-sm" style={{flexShrink:0}} disabled={blocked} onClick={()=>returnWork(row)}>Return to Karbon work</button>}{row.already_linked&&result?.allow_submit_close&&!result?.allow_status_changes&&<button type="button" className="cb-btn cb-btn-sm" style={{flexShrink:0}} disabled={blocked} onClick={()=>changeStatus(row,'Completed',true)}>Close Karbon work</button>}</div><div className="ww-work-meta kw-work-meta" style={{paddingLeft:0}}><small>{row.already_planned?'Added to Planner · ':row.already_linked?'Already linked · ':''}{row.start_date&&row.start_date>today?'Upcoming':'Current work'} · {row.status}{row.secondary_status?` / ${row.secondary_status}`:''}{row.work_type?` · ${row.work_type}`:''}</small>{row.start_date&&<small>Start: {dateLabel(row.start_date)}</small>}<small className={status.overdue?'ww-overdue':status.soon?'ww-risk':''}>{row.deadline_date?`${status.overdue?'Overdue':row.deadline_date===today?'Due today':'Due'} · ${dateLabel(row.deadline_date)}`:'No deadline or due date'}{row.deadline_source==='DueDate'?' (Karbon due date)':''}</small></div></div>;})}</details>;})}
    {hasMoreGroups&&<div ref={moreRef} style={{display:'flex',justifyContent:'center',padding:'10px 0'}}><button type="button" className="cb-btn cb-btn-sm" onClick={()=>setRenderGroupCount(count=>Math.min(count+GROUP_RENDER_BATCH,groups.length))}>Show more clients ({Math.min(renderGroupCount,groups.length)} of {groups.length})</button></div>}
    </div>
    {batch&&context&&!context.reuse_existing&&renderTaskForm?.({formKey:context.work_key,preview:{title:context.title,clientId:context.client_id,writable:true,templatePolicy:context.template_policy,mappedTasks:[],mappingBlocked:false,setupAllowed:false},planLabel,batchProgress:{index:batch.index+1,total:batch.items.length,imported:batch.imported,clientName:current?.client_name,status:current?.secondary_status||current?.status,deadline:current?.deadline_date?dateLabel(current.deadline_date):null},onClose:cancelBatch,onCreate:payloads=>submitCurrent(payloads,false),onSkip:batch.items.length>1?skipCurrent:null})}
    </section>;
}
