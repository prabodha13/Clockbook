import {useEffect,useMemo,useRef,useState} from 'react';
import {api,getToken} from './api.js';
import {deadlineStatus} from './workweekDates.js';

const dateLabel=day=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${day}T12:00:00Z`));
export default function KarbonWorkPreview({today,query,onUnavailable}) {
  const [result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[lastLoaded,setLastLoaded]=useState(null),[showLinked,setShowLinked]=useState(false);
  const live=useRef(true),lock=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  async function load(){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setResult(null);setLastLoaded(null);
    const token=getToken();
    try{
      const data=await api.getKarbonPlannerPreview();
      if(!live.current||token!==getToken())return;
      if(!data?.available){
        if(['disabled','not_authorised'].includes(data?.reason)){onUnavailable();return;}
        setError(data?.reason==='identity_unverified'?'Your Karbon identity could not be verified. Ask an administrator to check your account.':'Karbon work could not be retrieved. Check the integration and try again.');return;
      }
      setResult(data);setLastLoaded(new Date());
    }catch(e){if(live.current&&token===getToken())setError(e.status===429?'Please wait before refreshing again.':'Could not retrieve Karbon work. Try again later.');}
    finally{lock.current=false;if(live.current&&token===getToken())setBusy(false);}
  }
  const rows=useMemo(()=>{
    const q=query.trim().toLowerCase();
    return (result?.items||[]).filter(r=>(showLinked||!r.already_linked)&&(!q||`${r.client_name} ${r.title} ${r.client_code}`.toLowerCase().includes(q)));
  },[result,query,showLinked]);
  const groups=useMemo(()=>{
    const g=new Map();for(const row of rows){const key=row.client_id?`linked:${row.client_id}`:`unlinked:${JSON.stringify([row.client_code,row.client_name])}`;if(!g.has(key))g.set(key,[]);g.get(key).push(row);}return [...g.values()];
  },[rows]);
  return <section className="ww-lane ww-planned-list"><div className="ww-lane-heading"><div className="ww-lane-head"><strong>Karbon work</strong><small>Read-only preview</small></div><small className="ww-day-date">Directly assigned, authorised work items. Nothing is added to Planner yet.</small></div>
    <div className="ww-bulk"><button type="button" className="cb-btn cb-btn-primary" onClick={load} disabled={busy}>{busy?'Loading…':result?'Refresh Karbon work':'Load Karbon work'}</button><label className="ww-weekends"><input type="checkbox" checked={showLinked} onChange={e=>setShowLinked(e.target.checked)}/> Show already linked work</label>{lastLoaded&&<small>Retrieved {lastLoaded.toLocaleTimeString()}</small>}</div>
    {error&&<div className="ww-error" role="alert">{error}</div>}
    {result?.partial&&<div className="ww-error" role="status">Retrieval reached its safety limit. Results are incomplete; more items may exist in Karbon.</div>}
    <div className="ww-lane-body">{result?.diagnostics&&<details style={{padding:'8px 12px',margin:'8px 0',border:'1px solid #d8dcd8',borderRadius:6}}><summary>Retrieval diagnostics (administrator only)</summary><small>Counts cover fetched pages only. Client matching issues may include visible unmatched work; excluded work details are not shown.</small><dl style={{display:'grid',gridTemplateColumns:'minmax(180px, 1fr) auto',gap:'4px 16px',maxWidth:560}}>{Object.entries({returned:'Returned by Karbon',pages:'Pages fetched',assignment_mismatch:'Assignee mismatch',status_excluded:'Status excluded',missing_or_invalid_fields:'Missing or invalid required fields',client_not_found:'Client code missing or not found',client_ambiguous:'Ambiguous client code',client_access_excluded:'Client access excluded',client_name_conflict:'Client name conflict',duplicates:'Duplicate work keys',eligible:'Visible work items',matched:'Matched clients (work items)',unmatched_visible:'Visible unmatched work',unmatched_scope_excluded:'Unmatched work withheld for access scope',already_linked:'Already linked (of eligible)',eligible_without_deadline:'No deadline or due date (of eligible)',due_date_fallback:'Due date used (of eligible)'}).map(([key,label])=><div key={key} style={{display:'contents'}}><dt>{label}</dt><dd style={{margin:0}}>{result.diagnostics[key]??0}</dd></div>)}</dl><strong>Returned primary statuses</strong><dl>{Object.entries(result.diagnostics.status_counts||{}).map(([status,count])=><div key={status}><dt>{status}</dt><dd>{count}</dd></div>)}</dl><small>Retrieval incomplete: {result.partial?'Yes':'No'}</small></details>}
    {!result&&!busy&&!error&&<div className="ww-empty">Load your assigned Karbon work to test the integration.</div>}{result&&<small>{rows.length} work items shown</small>}{result&&!rows.length&&<div className="ww-empty">No matching work items.</div>}
    {groups.map(group=><details className="ww-client" key={group[0].client_id?`linked:${group[0].client_id}`:`unlinked:${JSON.stringify([group[0].client_code,group[0].client_name])}`} open><summary><span>{group[0].client_name}</span><small>{group.length} work {group.length===1?'item':'items'}</small></summary>{group.map(row=>{const status=row.deadline_date?deadlineStatus(row.deadline_date,today,null):{};return <div key={row.work_key} className={`ww-work ${status.overdue?'ww-work-late':status.soon?'ww-work-soon':''}`} style={{padding:10}}><strong>{row.title}</strong>{row.client_linked===false&&<div className="ww-risk" style={{fontSize:12}}>Client not linked · Mapping required before planning</div>}<div className="ww-work-meta" style={{paddingLeft:0}}><small>{row.already_linked?'Already linked · ':''}{row.start_date&&row.start_date>today?'Upcoming':'Current work'} · {row.status}</small>{row.start_date&&<small>Start: {dateLabel(row.start_date)}</small>}<small className={status.overdue?'ww-overdue':status.soon?'ww-risk':''}>{row.deadline_date?`${status.overdue?'Overdue':row.deadline_date===today?'Due today':'Due'} · ${dateLabel(row.deadline_date)}`:'No deadline or due date'}{row.deadline_source==='DueDate'?' (Karbon due date)':''}</small></div></div>;})}</details>)}
    </div></section>;
}
