import {useEffect,useRef,useState} from 'react';
import {api,getToken} from './api.js';

export default function KarbonPlannerSettings({readOnly=false,onSaved,demoAdmin=false}) {
  const [config,setConfig]=useState(null),[enabled,setEnabled]=useState(false),[ids,setIds]=useState([]),[nativeEnabled,setNativeEnabled]=useState(true);
  const [allowStatus,setAllowStatus]=useState(false),[allowClose,setAllowClose]=useState(false),[completionNotes,setCompletionNotes]=useState(false);
  const [search,setSearch]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [staffOpen,setStaffOpen]=useState(false);
  const alive=useRef(false),lock=useRef(false);
  function apply(data){setConfig(data);setEnabled(data.configured_enabled===true);setIds(data.member_ids||[]);setNativeEnabled(data.native_automations_enabled!==false);setAllowStatus(data.allow_status_changes===true);setAllowClose(data.allow_submit_close===true);setCompletionNotes(data.record_completion_notes===true);}
  async function load(){
    const token=getToken();setError('');setMessage('');
    try{const data=await api.getKarbonPlannerSettings(demoAdmin);if(alive.current&&token===getToken())apply(data);}
    catch(e){if(alive.current&&token===getToken())setError(e.message||'Could not load Karbon work settings');}
  }
  useEffect(()=>{alive.current=true;load();return()=>{alive.current=false;};},[]);
  async function save(){
    if(!config||readOnly||lock.current)return;
    if(nativeEnabled!==config.native_automations_enabled && !window.confirm(nativeEnabled?"Resume native Automations? Existing schedules retain their dates, so due occurrences may be generated.":"Pause native Automations for this workspace? Existing tasks and schedules will be retained, but no new recurring work will be released."))return;
    lock.current=true;setBusy(true);setError('');setMessage('');const token=getToken();
    try{const data=await api.saveKarbonPlannerSettings({enabled,member_ids:ids,version:config.version,native_automations_enabled:nativeEnabled,allow_status_changes:allowStatus,allow_submit_close:allowClose,record_completion_notes:completionNotes},demoAdmin);if(alive.current&&token===getToken()){apply(data);setMessage('Karbon work settings saved.');if(onSaved)await onSaved();}}
    catch(e){if(alive.current&&token===getToken())setError(e.message||'Could not save Karbon work settings');}
    finally{lock.current=false;if(alive.current&&token===getToken())setBusy(false);}
  }
  const workspacePolicy=config?.can_manage_workspace_policy===true;
  const nativePolicy=config?.can_manage_native_automations===true;
  const dirty=!!config&&(completionNotes!==(config.record_completion_notes===true)||allowStatus!==(config.allow_status_changes===true)||allowClose!==(config.allow_submit_close===true)||nativeEnabled!==(config.native_automations_enabled!==false)||enabled!==config.configured_enabled||(workspacePolicy&&enabled&&!config.enabled)||JSON.stringify([...ids].sort())!==JSON.stringify([...(config.member_ids||[])].sort()));
  const shown=(config?.members||[]).filter(m=>m.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <div style={{marginTop:16,paddingTop:12,borderTop:'1px solid var(--line)'}}>
    <div className="cb-tmpl-name">Karbon work in Planner</div>
    <div className="cb-hint" style={{margin:'6px 0 10px'}}>Enable the Karbon work tab for selected employees. Only directly assigned, authorised work is retrieved. This does not change the Karbon Check pilot. Native Automations can be paused independently by the workspace owner.</div>
    {!config&&!error&&<div className="cb-hint">Loading settings…</div>}
    {config&&<>
      <div className="cb-hint" style={{marginBottom:8}}>Status: <strong>{config.enabled?'Enabled':config.configured_enabled?'Inactive — approval or credentials changed':'Disabled'}</strong></div>
      {!config.ready&&<div className="cb-hint" style={{marginBottom:8}}>{!config.connected?'Ask an integration administrator to connect Karbon first. ':''}{!config.public_access_approved?'Public-only API access must be approved by the deployment administrator. ':''}{!config.deployment_enabled?'The deployment safety switch is off.':''}</div>}
      {!workspacePolicy&&<div className="cb-hint" style={{marginBottom:8}}>You can manage authorised employees in your own pod only. Workspace settings are read-only.</div>}
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,320px),1fr))',gap:10,maxWidth:1000,marginBottom:8}}>
      <div style={{border:'1px solid var(--line)',borderRadius:9,padding:12,background:'var(--surface)'}}>
      <div className="cb-label" style={{marginBottom:8,fontWeight:600,paddingBottom:8,borderBottom:"1px solid var(--line)"}}>Planning &amp; Automations</div>
      <label style={{display:'flex',alignItems:'center',gap:8,marginBottom:10}}><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)} disabled={busy||readOnly||!workspacePolicy||(!config.ready&&!enabled)}/> Enable Karbon work in Planner</label>
      <label style={{display:'flex',alignItems:'center',gap:8,marginBottom:4}}><input type="checkbox" checked={nativeEnabled} disabled={busy||readOnly||!nativePolicy} onChange={e=>setNativeEnabled(e.target.checked)}/> Enable native ClockBook Automations</label>
      <div className="cb-hint" style={{marginBottom:0}}>When disabled, native recurring releases stop. Existing schedules, generated work and recorded time are retained. Re-enabling may generate due occurrences; review schedule dates first.</div>
      </div>
      <div style={{border:'1px solid var(--line)',borderRadius:9,padding:12,background:'var(--surface)'}}>
      <div className="cb-label" style={{marginBottom:8,fontWeight:600,paddingBottom:8,borderBottom:"1px solid var(--line)"}}>Karbon write permissions</div>
      <label style={{display:'flex',alignItems:'center',gap:8,marginBottom:8}}><input type="checkbox" checked={allowStatus} disabled={busy||readOnly||!workspacePolicy} onChange={e=>setAllowStatus(e.target.checked)}/> Allow Karbon work status changes</label>
      <label style={{display:'flex',alignItems:'center',gap:8,marginBottom:8}}><input type="checkbox" checked={allowClose} disabled={busy||readOnly||!workspacePolicy} onChange={e=>setAllowClose(e.target.checked)}/> Allow Submit &amp; close for Karbon work</label>
      <label style={{display:'flex',alignItems:'center',gap:8,marginBottom:8}}><input type="checkbox" checked={completionNotes} disabled={busy||readOnly||!workspacePolicy} onChange={e=>setCompletionNotes(e.target.checked)}/> Record completion notes in Karbon</label>
      <div className="cb-hint" style={{marginBottom:8}}>Add an employee-attributed note after a confirmed completion. Notes are optional and a failed note does not reverse completion or submitted time.</div>
      <div className="cb-hint" style={{marginBottom:0}}>These permissions apply only to authorised employees listed below. Status changes write directly to Karbon.</div>
      </div></div>
      <div style={{maxWidth:1000,border:'1px solid var(--line)',borderRadius:9,padding:12,marginBottom:10}}>
      <button type="button" aria-expanded={staffOpen} onClick={()=>setStaffOpen(open=>!open)} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,width:'100%',border:0,background:'transparent',color:'inherit',textAlign:'left',padding:0,cursor:'pointer'}}>
        <span><span className="cb-label" style={{fontWeight:600}}>Authorised employees ({ids.length})</span><span className="cb-hint" style={{display:'block',marginTop:3}}>Manage employee access to Karbon work</span></span>
        <span className="cb-hint" aria-hidden="true">{staffOpen?'Hide staff ▴':'Show staff ▾'}</span>
      </button>
      {staffOpen && <div style={{marginTop:10}}>
      <input className="cb-input" style={{maxWidth:360,marginBottom:8}} placeholder="Search employees" value={search} onChange={e=>setSearch(e.target.value)} />
      <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}>
        <button type="button" className="cb-btn cb-btn-sm" disabled={busy||readOnly||!shown.length} onClick={()=>setIds(old=>[...new Set([...old,...shown.map(m=>m.id)])])}>Select visible</button>
        <button type="button" className="cb-btn cb-btn-sm" disabled={busy||readOnly||!ids.length} onClick={()=>setIds([])}>Clear selection</button>
      </div>
      <div style={{maxHeight:220,overflowY:'auto',border:'1px solid var(--line)',borderRadius:6,padding:8,maxWidth:520}}>
        {shown.map(m=><label key={m.id} style={{display:'flex',gap:8,alignItems:'center',padding:'5px 2px'}}><input type="checkbox" checked={ids.includes(m.id)} disabled={busy||readOnly} onChange={e=>setIds(old=>e.target.checked?[...old,m.id]:old.filter(id=>id!==m.id))}/>{m.name}</label>)}
        {!shown.length&&<div className="cb-hint">No matching employees.</div>}
      </div>
      </div>}
      </div>
      <div className="cb-hint" style={{margin:'8px 0'}}>Confirm that the configured Karbon API credentials exclude private and hidden work before enabling. Changing credentials invalidates the saved approval.</div>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button type="button" className="cb-btn cb-btn-primary" disabled={busy||readOnly||!dirty||(workspacePolicy&&enabled&&(!config.ready||!ids.length))} onClick={save}>{busy?'Saving…':'Save Karbon work settings'}</button><button type="button" className="cb-btn" disabled={busy} onClick={load}>Reload settings</button></div>
    </>}
    {!config&&error&&<button type="button" className="cb-btn cb-btn-sm" onClick={load}>Retry</button>}
    {error&&<div className="cb-error" role="alert" style={{marginTop:8}}>{error}</div>}{message&&<div className="cb-hint" role="status" style={{marginTop:8}}>{message}</div>}
  </div>;
}
