import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,Calendar,ChevronDown,ChevronLeft,ChevronRight,GripVertical,RefreshCw,Trash2} from 'lucide-react';
import {api,getToken} from './api.js';
import {mondayOf,shiftDay,weekDays,relativeWeekLabel} from './workweekDates.js';
import {flattenDrafts,expandSelection,affectedProposals,selectionItems,karbonCloseRequest,availableWorkGroups,packAvailableMoves,returnedAvailableKeys} from './mcpProposalDrafts.js';
import {canDropOnDay,dayFromTarget,createDragScroller} from './mcpDragScroll.js';
import './mcpProposalReview.css';

const CODE=/^mcp_[a-f0-9]{32}$/;
const AVAILABLE='available';
const LABELS={create:'Create task',import:'Import Karbon task',continue:'Continue linked work',move:'Reschedule existing task'};
const dateLabel=(d,opts={weekday:'long',day:'numeric',month:'short'})=>d?new Intl.DateTimeFormat('en-GB',{...opts,timeZone:'UTC'}).format(new Date(d+'T12:00:00Z')):'Available work';
const expiryLabel=value=>new Date(value*1000).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
function periodLabel(p){return p?[p.type,p.year,p.number!=null?`Period ${p.number}`:null,p.start,p.end].filter(x=>x!=null).join(' / '):'Not selected';}

// Access is already prefetched by the app. Only the count refreshes asynchronously.
export function McpProposalNav({onClick}){
  const [count,setCount]=useState(0);
  useEffect(()=>{
    let live=true,loading=false;
    const refresh=async()=>{if(loading||document.visibilityState!=='visible')return;loading=true;const token=getToken();
      try{const data=await api.getPendingMcpProposals();if(live&&token===getToken())setCount((data.proposals||[]).reduce((n,p)=>n+(p.item_count||0),0));}
      catch{if(live&&token===getToken())setCount(0);}finally{loading=false;}};
    refresh();const timer=setInterval(refresh,20000);
    document.addEventListener('visibilitychange',refresh);window.addEventListener('focus',refresh);
    return()=>{live=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('focus',refresh);};
  },[]);
  return <button type="button" className="cb-btn mcp-proposal-nav" onClick={onClick}>Review proposals<span className="mcp-proposal-count" style={{visibility:count?"visible":"hidden"}} aria-hidden={!count}>{count||0}</span></button>;
}

function Detail({item}){
  return <details className="mcp-row-details"><summary>Details</summary><dl>
    {item.operation==='move'&&<><dt>Previous date</dt><dd>{dateLabel(item.previous_planned_date)}</dd></>}
    <dt>Role / task type</dt><dd>{item.work_role} / {item.task_type}</dd>
    {item.template_name&&<><dt>Template</dt><dd>{item.template_name}{item.template_policy==='mandatory'?' (mandatory)':''}</dd></>}
    {item.bank_account_id&&<><dt>Bank account</dt><dd>{item.bank_account_label} ({item.bank_account_id})</dd></>}
    <dt>Work period</dt><dd>{periodLabel(item.period)}{item.period_required_at_completion&&!item.period?' (required at completion)':''}</dd>
    {item.metric_label&&<><dt>Completion count</dt><dd>{item.metric_label}</dd></>}
    {item.karbon_title&&<><dt>Karbon work</dt><dd>{item.karbon_title} · {item.karbon_status} · {item.karbon_work_type}</dd></>}
    {item.original_deadline&&item.original_deadline!==item.deadline&&<><dt>Linked deadline</dt><dd>{item.original_deadline} (unchanged)</dd></>}
    {item.previous_task_id&&<><dt>Previous task</dt><dd>{item.previous_task_id} · submitted time retained</dd></>}
    <dt>Proposal reference</dt><dd>{item.proposal.proposal_id}</dd>
  </dl></details>;
}

export default function McpProposalReview({today,onBack,onApplied,tasks=[],workIndex=new Map(),groupingReady=false,ownerId}){
  const [proposals,setProposals]=useState([]),[canClose,setCanClose]=useState(false),[selected,setSelected]=useState([]);
  const [week,setWeek]=useState(()=>mondayOf(today)),[following,setFollowing]=useState(false),[collapsed,setCollapsed]=useState({}),[query,setQuery]=useState('');
  const [busy,setBusy]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState(''),[over,setOver]=useState('');
  const [reference,setReference]=useState('');
  const [availableSelection,setAvailableSelection]=useState([]);
  const [dragKind,setDragKind]=useState('');
  const listRef=useRef(null),scroller=useRef(null);
  const [loaded,setLoaded]=useState(false),[refreshing,setRefreshing]=useState(true);
  const lock=useRef(false),live=useRef(true),drag=useRef([]),availableDrag=useRef([]),session=useRef(getToken());
  const valid=()=>live.current&&session.current===getToken();
  const assertLive=()=>{if(!valid())throw Error('Session changed. Reopen Planner.');};
  const rows=useMemo(()=>flattenDrafts(proposals),[proposals]), selectedRows=rows.filter(r=>selected.includes(r.key));
  const days=weekDays(week), followingDays=weekDays(shiftDay(week,7)), shownDays=following?[...days,...followingDays]:days, datedWeeks=[...new Set(rows.filter(r=>r.planned_date).map(r=>mondayOf(r.planned_date)))].sort();
  const existing=tasks.filter(t=>t.owner_id===ownerId&&['todo','running','paused'].includes(t.status));
  const plannedMoveIds=new Set(rows.filter(r=>r.operation==='move').map(r=>r.task_id));
  const availableGroups=useMemo(()=>availableWorkGroups(tasks,workIndex,ownerId,rows,groupingReady),[tasks,workIndex,ownerId,rows,groupingReady]);
  const visibleAvailable=availableGroups.filter(g=>!query.trim()||[g.clientName,g.name,...g.members.flatMap(t=>[t.name,t.task_type])].filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const selectableAvailable=visibleAvailable.filter(g=>!g.reason).map(g=>g.key);
  const selectedAvailable=availableGroups.filter(g=>!g.reason&&availableSelection.includes(g.key));
  function toggleAvailable(keys){setAvailableSelection(prev=>keys.every(k=>prev.includes(k))?prev.filter(k=>!keys.includes(k)):[...new Set([...prev,...keys])]);}
  const matches=r=>!query.trim()||[r.name,r.client_name,r.karbon_title,r.task_type].filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase());
  function changeSelection(keys){const expanded=expandSelection(rows,keys);setSelected(prev=>expanded.every(k=>prev.includes(k))?prev.filter(k=>!expanded.includes(k)):[...new Set([...prev,...expanded])]);}
  async function refresh(){
    setRefreshing(true);
    try{const data=await api.getPendingMcpProposals(true);assertLive();setProposals(data.proposals||[]);setCanClose(data.can_close_karbon===true);setSelected([]);setLoaded(true);setAvailableSelection([]);}
    finally{if(valid())setRefreshing(false);}
  }
  useEffect(()=>{live.current=true;lock.current=true;refresh().catch(e=>{if(valid())setError(e.message||'Could not load proposals.');}).finally(()=>{lock.current=false;if(valid())setBusy(false);});return()=>{live.current=false;};},[]);
  async function run(action,{reload=true}={}){
    if(lock.current||!valid())return;
    lock.current=true;setBusy(true);setError('');setMessage('');
    let failure='';
    try{await action();}catch(e){failure=e?.code==='REQUEST_TIMEOUT'?'Response timed out. Check the pending proposals and actual work before retrying.':e.message||'The action could not be confirmed.';}
    finally{
      if(valid()&&reload){try{await refresh();}catch(e){failure+=(failure?' ':'')+'Reload proposals before making further changes.';setProposals([]);setSelected([]);setLoaded(false);}}
      lock.current=false;if(valid()){setBusy(false);if(failure)setError(failure);}
    }
  }
  async function draftEdit(p,action,items){
    assertLive();return api.editMcpProposal(p.proposal_id,{digest:p.digest,action,items});
  }
  function move(keys,destination){
    if(lock.current||!valid())return;
    if(destination!==AVAILABLE&&destination<today)return;
    const groups=affectedProposals(rows,keys);if(!groups.length)return;
    run(async()=>{
      let count=0;
      for(const g of groups){
        const chosen=new Set(g.selected.map(r=>r.key));
        const returned=returnedAvailableKeys(g.all,[...chosen],destination);
        const items=g.all.filter(r=>!returned.has(r.key)).map(r=>({index:r.index,planned_date:chosen.has(r.key)?(destination===AVAILABLE?null:destination):r.planned_date??null}));
        if(!returned.size&&!g.selected.some(r=>(r.planned_date||AVAILABLE)!==destination))continue;
        await draftEdit(g.proposal,'edit',items);count+=g.selected.length;
      }
      if(valid())setMessage(count?`${count} draft task(s) moved. Nothing was applied.`:'Draft dates unchanged.');
    });
  }
  function stageAvailable(keys,destination){
    if(lock.current||!valid()||!loaded||destination===AVAILABLE||destination<today)return;
    const batches=packAvailableMoves(availableGroups,keys,destination);
    if(!batches.length)return;
    if(proposals.length+batches.length>10){setError('This selection would exceed the ten pending proposal limit. Approve or remove some drafts, or select a smaller batch.');return;}
    const planned=availableGroups.filter(g=>keys.includes(g.key)).flatMap(g=>g.scheduled);
    if(planned.length&&!window.confirm(`This linked work includes ${planned.length} already planned task(s). Move the complete queued group to ${dateLabel(destination)} in the draft? Nothing changes until approval.`))return;
    run(async()=>{
      let staged=0;
      try{
        for(const moves of batches){
          assertLive();
          const request_id='browser_plan_'+(globalThis.crypto?.randomUUID?.()||`${Date.now()}_${Math.random().toString(36).slice(2)}`);
          const p=await api.stageMcpPlan({request_id,moves});
          if(p.status!=='awaiting_confirmation')throw Error('Draft was not confirmed. Refresh before trying again.');
          staged+=p.items.length;
          if(valid())setMessage(`${staged} existing task(s) added to the draft. Nothing was applied.`);
        }
      }catch(e){throw Error((staged?`${staged} task(s) were drafted; remaining work was not confirmed. `:'')+(e.message||'Could not draft existing work. Refresh before retrying.'));}
    });
  }
  function remove(keys){
    if(lock.current||!valid())return;
    const groups=affectedProposals(rows,keys),count=groups.reduce((n,g)=>n+g.selected.length,0);
    if(!count||!window.confirm(`Remove ${count} proposed task(s) from the draft? Existing ClockBook tasks and Karbon statuses will not change.`))return;
    run(async()=>{for(const g of groups){const chosen=new Set(g.selected.map(r=>r.key));await draftEdit(g.proposal,'edit',selectionItems(g.all.filter(r=>!chosen.has(r.key))));}if(valid())setMessage(`${count} proposed task(s) removed.`);});
  }
  function approve(keys){
    if(lock.current||!valid())return;
    let groups=affectedProposals(rows,keys);
    if(!groups.length)return;
    const actions=groups.flatMap(g=>g.selected);
    // Full approvals first keep the existing ten-pending cap available for a split.
    groups=groups.sort((a,b)=>Number(b.selected.length===b.all.length)-Number(a.selected.length===a.all.length));
    if(!window.confirm(`Approve ${actions.length} proposed action(s) across ${groups.length} proposal(s)? Each proposal is checked and applied separately. If one fails, remaining proposals are not applied.`))return;
    const outstanding=actions.some(r=>r.requires_outstanding_confirmation),late=actions.some(r=>r.after_deadline);
    if(outstanding&&!window.confirm('Confirm all selected Karbon work still needs to be performed. Already completed work should be removed or closed separately.'))return;
    if(late&&!window.confirm('Some selected work is planned after its deadline. Confirm these dates.'))return;
    run(async()=>{
      let applied=0;
      try{
        for(const g of groups){
          let target=g.proposal;
          if(g.selected.length!==g.all.length){
            const result=await draftEdit(target,'split',selectionItems(g.selected));target=result.split;
            if(!target?.digest)throw Error('Unable to separate selected work. Reload proposals.');
          }
          assertLive();
          const result=await api.approveMcpProposal(target.proposal_id,{digest:target.digest,confirm:true,confirm_outstanding:outstanding,confirm_late:late});
          if(result.status!=='executed')throw Error('Approval was not confirmed.');
          applied+=result.results.length;
          if(valid())setMessage(`${applied} action(s) approved.`);
        }
      }finally{if(applied&&valid())try{await onApplied?.();}catch{setMessage(`${applied} action(s) approved. Refresh Planner to see changes.`);}}
    });
  }
  function closeKarbon(keys){
    if(lock.current||!valid())return;
    const groups=affectedProposals(rows,keys),chosen=groups.flatMap(g=>g.selected);
    if(!canClose||!chosen.length||chosen.some(r=>!r.karbon_work_id))return;
    const workIds=[...new Set(chosen.map(r=>r.karbon_work_id))];
    // External status changes are intentionally separate, explicitly confirmed
    // live actions. Reuse Karbon's permission/status/linked-history checks.
    run(async()=>{
      const fresh=await api.getKarbonPlannerPreview(true);assertLive();
      const byKey=new Map((fresh.items||[]).map(r=>[r.work_key,r]));
      if(workIds.some(k=>!karbonCloseRequest(fresh,k)))throw Error('Selected Karbon work is unavailable or status changes are not permitted. Sync Karbon work and verify before retrying.');
      const label=workIds.map(k=>byKey.get(k).title||chosen.find(r=>r.karbon_work_id===k)?.karbon_title||k).join('\n');
      if(!window.confirm(`Confirm these ${workIds.length} Karbon work item(s) are already completed:\n${label}\n\nThis immediately closes the work in Karbon, clears its secondary status, and removes related pending draft tasks. It does not submit or delete ClockBook tasks.`))return;
      const closed=new Set();let problem='';
      for(const k of workIds){
        try{assertLive();const result=await api.changeKarbonStatus(karbonCloseRequest(fresh,k));
          if(result.status!=='Completed')throw Error('Closure was not confirmed.');closed.add(k);
        }catch(e){problem=(e.message||'Closure not confirmed.')+' Sync Karbon before retrying.';break;}
      }
      if(closed.size){
        if(valid())setMessage(`${closed.size} Karbon work item(s) confirmed closed.`);
        try{for(const g of affectedProposals(rows,rows.filter(r=>closed.has(r.karbon_work_id)).map(r=>r.key))){
          const removed=new Set(g.selected.map(r=>r.key));await draftEdit(g.proposal,'edit',selectionItems(g.all.filter(r=>!removed.has(r.key))));
        }}catch{problem+=(problem?' ':'')+'Karbon closure succeeded, but some draft rows could not be removed. Refresh and remove them manually.';}
      }
      if(problem)throw Error(problem);
    });
  }
  function resetDrag(){drag.current=[];availableDrag.current=[];setOver('');setDragKind('');}
  useEffect(()=>{
    const controller=createDragScroller({getList:()=>listRef.current,onHover:setOver,onCancel:resetDrag});
    scroller.current=controller;
    return()=>{controller.dispose();scroller.current=null;};
  },[]);
  function startDrag(e,row){
    if(busy||!loaded){e.preventDefault();return;}
    availableDrag.current=[];drag.current=expandSelection(rows,selected.includes(row.key)?selected:[row.key]);
    e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain','clockbook-draft');
    setDragKind('draft');scroller.current?.start();
  }
  function startAvailableDrag(e,group){
    if(busy||!loaded||group.reason){e.preventDefault();return;}
    drag.current=[];availableDrag.current=availableSelection.includes(group.key)?selectedAvailable.map(g=>g.key):[group.key];
    e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain','clockbook-existing-work');
    setDragKind('existing');scroller.current?.start();
  }
  function endDrag(){scroller.current?.stop();resetDrag();}
  const currentDragKind=()=>drag.current.length?'draft':availableDrag.current.length?'existing':'';
  function onListDragOver(e){
    const kind=currentDragKind();
    if(!kind||busy)return;
    // Past dates and gaps are not valid destinations, but still permit the
    // internal drag to pass through and scroll towards future days.
    e.preventDefault();
    const day=dayFromTarget(listRef.current,e.target);
    e.dataTransfer.dropEffect=canDropOnDay(day,today,kind)?'move':'none';
    scroller.current?.track(e.clientX,e.clientY);
  }
  function onListDrop(e){
    const kind=currentDragKind();
    if(!kind)return;
    e.preventDefault();
    const day=dayFromTarget(listRef.current,document.elementFromPoint(e.clientX,e.clientY)),keys=drag.current,existingKeys=availableDrag.current;
    const allowed=canDropOnDay(day,today,kind);
    endDrag();
    if(busy||!allowed)return;
    if(keys.length)move(keys,day);else if(existingKeys.length)stageAvailable(existingKeys,day);
  }
  function keyboardMove(e,row){if(!['ArrowUp','ArrowDown'].includes(e.key)||!e.altKey||busy)return;e.preventDefault();
    const destinations=[AVAILABLE,...shownDays.filter(d=>d>=today)];const at=destinations.indexOf(row.planned_date||AVAILABLE);
    const target=destinations[Math.max(0,Math.min(destinations.length-1,at+(e.key==='ArrowUp'?-1:1)))];
    if(target)move(selected.includes(row.key)?selected:[row.key],target);
  }
  function skeletonLane(day){
    const key=day||AVAILABLE;
    return <section key={key} aria-hidden="true" className={`mcp-day ${day===today?'mcp-today':''} ${!day?'mcp-available':''}`}>
      <header className="mcp-day-head"><div className="cb-skeleton-bar mcp-skeleton-check"/><ChevronDown size={18}/><strong className="mcp-skeleton-date">{dateLabel(day)}</strong><div className="cb-skeleton-bar mcp-skeleton-count"/></header>
      <div className="cb-skeleton-row mcp-skeleton-row"><div className="cb-skeleton-bar mcp-skeleton-check"/><div className="cb-skeleton-main"><div className="cb-skeleton-bar cb-skeleton-title"/><div className="cb-skeleton-bar cb-skeleton-meta"/></div><div className="cb-skeleton-bar cb-skeleton-badge"/></div>
    </section>;
  }
  function existingAvailableRow(group){
    const blocked=busy||!loaded||!!group.reason,chosen=availableSelection.includes(group.key),linked=!!group.parent;
    return <article key={group.key} className={`mcp-available-row ${chosen?'mcp-selected':''}`}>
      <button type="button" className="mcp-grip" aria-label={`Drag existing ${group.name}; Alt Down to plan`} title={group.reason||'Drag existing work to a day to add it to the draft'} disabled={blocked} draggable={!blocked} onDragStart={e=>startAvailableDrag(e,group)} onDragEnd={endDrag} onKeyDown={e=>{if(e.altKey&&e.key==='ArrowDown'&&!blocked){e.preventDefault();const next=shownDays.find(d=>d>=today);if(next)stageAvailable(chosen?selectedAvailable.map(g=>g.key):[group.key],next);}}}><GripVertical size={18}/></button>
      <input type="checkbox" aria-label={`Select existing ${group.name} to drag`} disabled={blocked} checked={chosen&&!group.reason} onChange={()=>toggleAvailable([group.key])}/>
      <div className="mcp-row-main"><strong>{group.clientName}</strong><span>{group.name}</span><small>{linked?(group.parent.karbonWorkKey?'Karbon-linked work':'ClockBook-generated work'):`${group.members[0].task_type||'Task'}`} · Existing work{linked?` · ${group.available.length} available task(s)`:''}{group.scheduled.length?` · ${group.scheduled.length} already planned`:''}</small>
      {linked&&<details className="mcp-row-details"><summary>Linked tasks</summary><ul>{group.members.map(t=><li key={t.id}>{t.name}{t.execution_date?` · ${dateLabel(t.execution_date)}`:' · Available'}</li>)}</ul></details>}
      {group.reason&&<small className="mcp-existing-blocked">{group.reason}</small>}</div>
      <div className="mcp-row-meta">{group.deadline&&<small className={group.deadline<today?'ww-overdue':''}>Due {dateLabel(group.deadline,{day:'numeric',month:'short'})}</small>}<small>Not in draft</small></div>
    </article>;
  }
  function lane(day,items){
    const key=day||AVAILABLE,enabled=!day||day>=today;
    const visible=items.filter(matches),ids=visible.map(r=>r.key),confirmed=existing.filter(t=>!plannedMoveIds.has(t.id)&&(t.execution_date||null)===(day||null));
    const context=day?confirmed:confirmed.filter(t=>t.status!=='todo');
    const allChecked=ids.length>0&&ids.every(k=>selected.includes(k));
    const hovered=!!dragKind&&over===key,allowed=canDropOnDay(key,today,dragKind);
    return <section key={key} data-mcp-day={key} className={`mcp-day ${hovered?(allowed?'mcp-drop':'mcp-drop-blocked'):''} ${!enabled?'mcp-past':''} ${day===today?'mcp-today':''} ${!day?'mcp-available':''}`}>
      <header className="mcp-day-head">
        <input type="checkbox" aria-label={`Select all drafts for ${dateLabel(day)}`} disabled={busy||!ids.length} checked={allChecked} ref={el=>{if(el)el.indeterminate=ids.some(k=>selected.includes(k))&&!allChecked;}} onChange={()=>changeSelection(ids)}/>
        <button type="button" className="mcp-day-toggle" aria-expanded={!collapsed[key]} onClick={()=>setCollapsed(p=>({...p,[key]:!p[key]}))}><ChevronDown className={collapsed[key]?'mcp-folded':''} size={18}/><strong>{dateLabel(day)}</strong>{day===today&&<small>Today</small>}</button>
        {hovered&&<span className="mcp-drop-feedback">{allowed?'Release to plan here':!enabled?'Past date · choose today or later':'Choose a day'}</span>}
        {!enabled&&!hovered&&<span className="mcp-past-label">Past date · cannot drop</span>}
        <small>{items.length} proposed · {confirmed.length} existing</small>
      </header>
      {!collapsed[key]&&<>
        {visible.map(row=><article className={`mcp-draft-row ${selected.includes(row.key)?'mcp-selected':''}`} key={row.key}>
          <button type="button" className="mcp-grip" aria-label={`Drag ${row.name}; Alt Up or Down to move by keyboard`} title="Drag to a day or Available work" disabled={busy} draggable={!busy} onDragStart={e=>startDrag(e,row)} onDragEnd={endDrag} onKeyDown={e=>keyboardMove(e,row)}><GripVertical size={18}/></button>
          <input type="checkbox" aria-label={`Select ${row.name}`} checked={selected.includes(row.key)} onChange={()=>changeSelection([row.key])} disabled={busy}/>
          <div className="mcp-row-main"><strong>{row.client_name}</strong><span>{row.name}</span><small>{LABELS[row.operation]}{row.karbon_title?' · '+row.karbon_title:''}{row.proposal.groups?.filter(g=>g===row.proposal.groups[row.index]).length>1?' · Linked group':''}</small><Detail item={row}/></div>
          <div className="mcp-row-meta">{row.deadline&&<small className={row.after_deadline||row.deadline<today?'ww-overdue':''}>Due {dateLabel(row.deadline,{day:'numeric',month:'short'})}{row.after_deadline?' · Planned late':''}</small>}<small>Expires {expiryLabel(row.proposal.expires_at)}</small></div>
          <button type="button" className="cb-btn cb-btn-sm mcp-remove" title="Remove from draft" aria-label={`Remove ${row.name} from draft`} disabled={busy} onClick={()=>remove([row.key])}><Trash2 size={15}/></button>
        </article>)}
        {!visible.length&&(day||!visibleAvailable.length)&&<div className="mcp-drop-empty">{!enabled?'Past date':items.length?'No matching proposals':'Drop proposed work here'}</div>}
        {!day&&!!availableGroups.length&&<div className="mcp-available-existing"><div className="mcp-available-toolbar"><strong>Existing available work</strong><small>{availableGroups.reduce((n,g)=>n+g.available.length,0)} tasks</small><label><input type="checkbox" disabled={busy||!loaded||!selectableAvailable.length} checked={!!selectableAvailable.length&&selectableAvailable.every(k=>availableSelection.includes(k))} onChange={()=>toggleAvailable(selectableAvailable)}/> Select available to drag</label>{selectedAvailable.length>0&&<small>{selectedAvailable.reduce((n,g)=>n+g.members.length,0)} selected for drafting</small>}</div>{visibleAvailable.map(existingAvailableRow)}{!visibleAvailable.length&&<div className="mcp-drop-empty">No matching available work</div>}</div>}
        {!!context.length&&<details className="mcp-existing"><summary>{context.length} existing ClockBook task(s) · read-only</summary>{context.slice(0,100).map(t=><div key={t.id}><span>{t.client_name||''} · {t.name}</span><small>{workIndex.get(t.id)?.karbonWorkKey?'Karbon-linked':workIndex.get(t.id)?'ClockBook planned work':'Existing task'}{t.status!=='todo'?' · In progress':''}</small></div>)}{context.length>100&&<p>Showing first 100; see My Work for the rest.</p>}</details>}
      </>}
    </section>;
  }
  const visibleKeys=rows.filter(r=>(!r.planned_date||shownDays.includes(r.planned_date))&&matches(r)).map(r=>r.key);
  const otherCount=rows.filter(r=>r.planned_date&&!shownDays.includes(r.planned_date)).length;
  const firstLoad=busy&&!loaded;
  const renderDay=day=>firstLoad?skeletonLane(day):lane(day,rows.filter(r=>day?r.planned_date===day:!r.planned_date));
  return <div className="mcp-review-page"><header className="cb-page-head"><div><div className="cb-page-title cb-serif">Review proposals</div><div className="cb-page-sub">Edit Claude’s plan here before applying it to Planner.</div></div><button type="button" className="cb-btn" onClick={onBack} disabled={busy}><ArrowLeft size={16}/> My work</button></header>
    <div className="mcp-review-controls"><div className="ww-week-nav"><button className="cb-btn" aria-label="Previous week" onClick={()=>setWeek(w=>shiftDay(w,-7))}><ChevronLeft size={16}/></button><div className="ww-week-caption"><strong>{relativeWeekLabel(week,today)}</strong><small>{dateLabel(days[0],{day:'numeric',month:'short'})} – {dateLabel(days[6],{day:'numeric',month:'short',year:'numeric'})}</small></div><button className="cb-btn" aria-label="Next week" onClick={()=>setWeek(w=>shiftDay(w,7))}><ChevronRight size={16}/></button></div><button className="cb-btn" onClick={()=>setWeek(mondayOf(today))}><Calendar size={15}/> This week</button><button className="cb-btn" onClick={()=>setWeek(shiftDay(mondayOf(today),7))}>Next week</button><label className="mcp-following"><input type="checkbox" checked={following} onChange={e=>setFollowing(e.target.checked)}/> Show following week</label><input className="cb-input mcp-search" placeholder="Search client or task" aria-label="Search proposals" value={query} onChange={e=>setQuery(e.target.value)}/><button className="cb-btn mcp-refresh" disabled={busy} aria-label={refreshing?"Refreshing proposals":"Refresh proposals"} onClick={()=>run(async()=>{await onApplied?.();})}><RefreshCw className={refreshing?"mcp-refresh-spin":undefined} size={15}/> Refresh</button><span className="mcp-sr-only" role="status">{refreshing?"Loading proposals…":""}</span></div>
    {otherCount>0&&<div className="mcp-other-weeks"><small>{otherCount} proposed task(s) on other weeks.</small>{datedWeeks.filter(d=>d!==week&&(!following||d!==shiftDay(week,7))).map(d=><button key={d} className="cb-btn cb-btn-sm" onClick={()=>setWeek(d)}>{dateLabel(d,{day:'numeric',month:'short'})}</button>)}</div>}
    <div className="mcp-bulk-bar"><label><input type="checkbox" checked={visibleKeys.length>0&&visibleKeys.every(k=>selected.includes(k))} disabled={busy||!visibleKeys.length} onChange={()=>changeSelection(visibleKeys)}/> Select visible</label>{firstLoad?<div className="cb-skeleton-bar mcp-skeleton-bulk" aria-hidden="true"/>:<strong>{selectedRows.length} selected · {rows.length} proposed</strong>}<button className="cb-btn cb-btn-sm" disabled={busy||!rows.length} onClick={()=>changeSelection(rows.map(r=>r.key))}>Select all</button>{selectedRows.length>0&&<><button className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>setSelected([])}>Clear</button><button className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>remove(selected)}>Remove selected</button>{canClose&&selectedRows.every(r=>r.karbon_work_id)&&<button className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>closeKarbon(selected)}>Close in Karbon</button>}<button className="cb-btn cb-btn-primary" disabled={busy} onClick={()=>approve(selected)}>Approve selected</button></>}<button className="cb-btn cb-btn-primary mcp-approve-all" disabled={busy||!rows.length} onClick={()=>approve(rows.map(r=>r.key))}>Approve all weeks</button></div>
    {error&&<p role="alert" className="mcp-proposal-error">{error}</p>}{message&&<p role="status" className="mcp-proposal-success">{message}</p>}
    <div ref={listRef} className="mcp-day-list" aria-busy={refreshing} onDragOver={onListDragOver} onDrop={onListDrop}>{loaded&&!rows.length&&<p className="cb-hint">No pending proposals. Drag available work into a day or ask Claude to draft your work.</p>}{renderDay(null)}{days.map(renderDay)}{following&&<><h3 className="mcp-week-heading">{relativeWeekLabel(shiftDay(week,7),today)} · {dateLabel(followingDays[0],{day:'numeric',month:'short'})} – {dateLabel(followingDays[6],{day:'numeric',month:'short'})}</h3>{followingDays.map(renderDay)}</>}</div>
    <details className="mcp-proposal-manual"><summary>Look up a proposal by reference</summary><form onSubmit={e=>{e.preventDefault();run(async()=>{const p=await api.getMcpProposal(reference.trim());assertLive();if(p.status==='executed')setMessage(`Proposal executed: ${p.results.length} task(s).`);else if(p.status==='expired')setMessage('Proposal expired. Ask Claude to prepare a new one.');else {const d=p.items.find(i=>i.planned_date)?.planned_date;if(d)setWeek(mondayOf(d));setMessage('Pending proposal loaded in the list.');}});}}><input className="cb-input" aria-label="Proposal reference" value={reference} onChange={e=>setReference(e.target.value)} placeholder="mcp_..." maxLength={36}/><button className="cb-btn" disabled={busy||!CODE.test(reference.trim())}>Check reference</button></form></details>
    <p className="cb-hint">Drag proposed or existing available work by its handle. Linked groups stay together. Approving rechecks the final dates, permissions and work. Past dates cannot receive drops. Drag into the upper or lower part of the list to scroll; show the following week to plan across weeks. Existing dated work is shown for context; only approved draft changes are applied.</p>
  </div>;
}
