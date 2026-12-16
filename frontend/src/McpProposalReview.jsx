import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Calendar,ChevronDown,ChevronLeft,ChevronRight,GripVertical,RefreshCw,Trash2} from 'lucide-react';
import {api,getToken} from './api.js';
import {mondayOf,shiftDay,weekDays,relativeWeekLabel} from './workweekDates.js';
import {flattenDrafts,expandSelection,affectedProposals,selectionItems,karbonCloseRequest} from './mcpProposalDrafts.js';
import './mcpProposalReview.css';

const CODE=/^mcp_[a-f0-9]{32}$/;
const AVAILABLE='available';
const LABELS={create:'Create task',import:'Import Karbon task',continue:'Continue linked work',move:'Reschedule task'};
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

export default function McpProposalReview({today,onBack,onApplied,tasks=[],workIndex=new Map(),ownerId}){
  const [proposals,setProposals]=useState([]),[canClose,setCanClose]=useState(false),[selected,setSelected]=useState([]);
  const [week,setWeek]=useState(()=>mondayOf(today)),[following,setFollowing]=useState(false),[collapsed,setCollapsed]=useState({}),[query,setQuery]=useState('');
  const [busy,setBusy]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState(''),[over,setOver]=useState('');
  const [reference,setReference]=useState('');
  const [loaded,setLoaded]=useState(false),[refreshing,setRefreshing]=useState(true);
  const lock=useRef(false),live=useRef(true),drag=useRef([]),session=useRef(getToken());
  const valid=()=>live.current&&session.current===getToken();
  const assertLive=()=>{if(!valid())throw Error('Session changed. Reopen Planner.');};
  const rows=flattenDrafts(proposals), selectedRows=rows.filter(r=>selected.includes(r.key));
  const days=weekDays(week), followingDays=weekDays(shiftDay(week,7)), shownDays=following?[...days,...followingDays]:days, datedWeeks=[...new Set(rows.filter(r=>r.planned_date).map(r=>mondayOf(r.planned_date)))].sort();
  const existing=tasks.filter(t=>t.owner_id===ownerId&&['todo','running','paused'].includes(t.status));
  const plannedMoveIds=new Set(rows.filter(r=>r.operation==='move').map(r=>r.task_id));
  const matches=r=>!query.trim()||[r.name,r.client_name,r.karbon_title,r.task_type].filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase());
  function changeSelection(keys){const expanded=expandSelection(rows,keys);setSelected(prev=>expanded.every(k=>prev.includes(k))?prev.filter(k=>!expanded.includes(k)):[...new Set([...prev,...expanded])]);}
  async function refresh(){
    setRefreshing(true);
    try{const data=await api.getPendingMcpProposals(true);assertLive();setProposals(data.proposals||[]);setCanClose(data.can_close_karbon===true);setSelected([]);setLoaded(true);}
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
        const items=g.all.map(r=>({index:r.index,planned_date:chosen.has(r.key)?(destination===AVAILABLE?null:destination):r.planned_date??null}));
        if(!g.selected.some(r=>(r.planned_date||AVAILABLE)!==destination))continue;
        await draftEdit(g.proposal,'edit',items);count+=g.selected.length;
      }
      if(valid())setMessage(count?`${count} draft task(s) moved. Nothing was applied.`:'Draft dates unchanged.');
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
  function startDrag(e,row){if(busy){e.preventDefault();return;}drag.current=expandSelection(rows,selected.includes(row.key)?selected:[row.key]);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain','clockbook-draft');}
  function endDrag(){drag.current=[];setOver('');}
  function drop(e,day){e.preventDefault();const keys=drag.current;endDrag();if(keys.length)move(keys,day);}
  const dropProps=day=>({onDragOver:e=>{if(!busy&&drag.current.length&&(day===AVAILABLE||day>=today)){e.preventDefault();e.dataTransfer.dropEffect='move';setOver(day);}},onDragLeave:e=>{if(!e.currentTarget.contains(e.relatedTarget))setOver('');},onDrop:e=>drop(e,day)});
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
  function lane(day,items){
    const key=day||AVAILABLE,enabled=!day||day>=today;
    const visible=items.filter(matches),ids=visible.map(r=>r.key),confirmed=existing.filter(t=>(t.execution_date||null)===(day||null));
    const allChecked=ids.length>0&&ids.every(k=>selected.includes(k));
    return <section key={key} className={`mcp-day ${over===key?'mcp-drop':''} ${day===today?'mcp-today':''} ${!day?'mcp-available':''}`} {...(enabled?dropProps(key):{})}>
      <header className="mcp-day-head">
        <input type="checkbox" aria-label={`Select all drafts for ${dateLabel(day)}`} disabled={busy||!ids.length} checked={allChecked} ref={el=>{if(el)el.indeterminate=ids.some(k=>selected.includes(k))&&!allChecked;}} onChange={()=>changeSelection(ids)}/>
        <button type="button" className="mcp-day-toggle" aria-expanded={!collapsed[key]} onClick={()=>setCollapsed(p=>({...p,[key]:!p[key]}))}><ChevronDown className={collapsed[key]?'mcp-folded':''} size={18}/><strong>{dateLabel(day)}</strong>{day===today&&<small>Today</small>}</button>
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
        {!visible.length&&<div className="mcp-drop-empty">{!enabled?'Past date':items.length?'No matching proposals':'Drop proposed work here'}</div>}
        {!!confirmed.length&&<details className="mcp-existing"><summary>{confirmed.length} existing ClockBook task(s) · read-only</summary>{confirmed.slice(0,100).map(t=><div key={t.id}><span>{t.client_name||''} · {t.name}</span><small>{workIndex.get(t.id)?.karbonWorkKey?'Karbon-linked':workIndex.get(t.id)?'ClockBook planned work':'Existing task'}{plannedMoveIds.has(t.id)?' · Proposed move pending':''}{t.status!=='todo'?' · In progress':''}</small></div>)}{confirmed.length>100&&<p>Showing first 100; see My Work for the rest.</p>}</details>}
      </>}
    </section>;
  }
  const visibleKeys=rows.filter(r=>(!r.planned_date||shownDays.includes(r.planned_date))&&matches(r)).map(r=>r.key);
  const otherCount=rows.filter(r=>r.planned_date&&!shownDays.includes(r.planned_date)).length;
  const firstLoad=busy&&!loaded;
  const renderDay=day=>firstLoad?skeletonLane(day):lane(day,rows.filter(r=>day?r.planned_date===day:!r.planned_date));
  return <div className="mcp-review-page"><header className="cb-page-head"><div><div className="cb-page-title cb-serif">Review proposals</div><div className="cb-page-sub">Edit Claude’s plan here before applying it to Planner.</div></div><button type="button" className="cb-btn" onClick={onBack} disabled={busy}><ArrowLeft size={16}/> My work</button></header>
    <div className="mcp-review-controls"><div className="ww-week-nav"><button className="cb-btn" aria-label="Previous week" onClick={()=>setWeek(w=>shiftDay(w,-7))}><ChevronLeft size={16}/></button><div className="ww-week-caption"><strong>{relativeWeekLabel(week,today)}</strong><small>{dateLabel(days[0],{day:'numeric',month:'short'})} – {dateLabel(days[6],{day:'numeric',month:'short',year:'numeric'})}</small></div><button className="cb-btn" aria-label="Next week" onClick={()=>setWeek(w=>shiftDay(w,7))}><ChevronRight size={16}/></button></div><button className="cb-btn" onClick={()=>setWeek(mondayOf(today))}><Calendar size={15}/> This week</button><button className="cb-btn" onClick={()=>setWeek(shiftDay(mondayOf(today),7))}>Next week</button><label className="mcp-following"><input type="checkbox" checked={following} onChange={e=>setFollowing(e.target.checked)}/> Show following week</label><input className="cb-input mcp-search" placeholder="Search client or task" aria-label="Search proposals" value={query} onChange={e=>setQuery(e.target.value)}/><button className="cb-btn mcp-refresh" disabled={busy} aria-label={refreshing?"Refreshing proposals":"Refresh proposals"} onClick={()=>run(async()=>{})}><RefreshCw className={refreshing?"mcp-refresh-spin":undefined} size={15}/> Refresh</button><span className="mcp-sr-only" role="status">{refreshing?"Loading proposals…":""}</span></div>
    {otherCount>0&&<div className="mcp-other-weeks"><small>{otherCount} proposed task(s) on other weeks.</small>{datedWeeks.filter(d=>d!==week&&(!following||d!==shiftDay(week,7))).map(d=><button key={d} className="cb-btn cb-btn-sm" onClick={()=>setWeek(d)}>{dateLabel(d,{day:'numeric',month:'short'})}</button>)}</div>}
    <div className="mcp-bulk-bar"><label><input type="checkbox" checked={visibleKeys.length>0&&visibleKeys.every(k=>selected.includes(k))} disabled={busy||!visibleKeys.length} onChange={()=>changeSelection(visibleKeys)}/> Select visible</label>{firstLoad?<div className="cb-skeleton-bar mcp-skeleton-bulk" aria-hidden="true"/>:<strong>{selectedRows.length} selected · {rows.length} proposed</strong>}<button className="cb-btn cb-btn-sm" disabled={busy||!rows.length} onClick={()=>changeSelection(rows.map(r=>r.key))}>Select all</button>{selectedRows.length>0&&<><button className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>setSelected([])}>Clear</button><button className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>remove(selected)}>Remove selected</button>{canClose&&selectedRows.every(r=>r.karbon_work_id)&&<button className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>closeKarbon(selected)}>Close in Karbon</button>}<button className="cb-btn cb-btn-primary" disabled={busy} onClick={()=>approve(selected)}>Approve selected</button></>}<button className="cb-btn cb-btn-primary mcp-approve-all" disabled={busy||!rows.length} onClick={()=>approve(rows.map(r=>r.key))}>Approve all weeks</button></div>
    {error&&<p role="alert" className="mcp-proposal-error">{error}</p>}{message&&<p role="status" className="mcp-proposal-success">{message}</p>}
    <div className="mcp-day-list" aria-busy={refreshing}>{loaded&&!rows.length&&<p className="cb-hint">No pending proposals. Ask Claude to draft your work.</p>}{renderDay(null)}{days.map(renderDay)}{following&&<><h3 className="mcp-week-heading">{relativeWeekLabel(shiftDay(week,7),today)} · {dateLabel(followingDays[0],{day:'numeric',month:'short'})} – {dateLabel(followingDays[6],{day:'numeric',month:'short'})}</h3>{followingDays.map(renderDay)}</>}</div>
    <details className="mcp-proposal-manual"><summary>Look up a proposal by reference</summary><form onSubmit={e=>{e.preventDefault();run(async()=>{const p=await api.getMcpProposal(reference.trim());assertLive();if(p.status==='executed')setMessage(`Proposal executed: ${p.results.length} task(s).`);else if(p.status==='expired')setMessage('Proposal expired. Ask Claude to prepare a new one.');else {const d=p.items.find(i=>i.planned_date)?.planned_date;if(d)setWeek(mondayOf(d));setMessage('Pending proposal loaded in the list.');}});}}><input className="cb-input" aria-label="Proposal reference" value={reference} onChange={e=>setReference(e.target.value)} placeholder="mcp_..." maxLength={36}/><button className="cb-btn" disabled={busy||!CODE.test(reference.trim())}>Check reference</button></form></details>
    <p className="cb-hint">Drag proposed work by its handle. Linked groups stay together. Approving rechecks the final dates, permissions and work. Show the following week to drag across weeks. Existing tasks are for context only.</p>
  </div>;
}
