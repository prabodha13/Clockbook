import { useEffect, useRef, useState } from 'react';
import { api, getToken } from './api.js';

export default function McpSettings({ workspaceId }) {
  const [policy, setPolicy] = useState(null), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const [expanded, setExpanded] = useState(false), [search, setSearch] = useState('');
  const alive = useRef(false), requestId = useRef(0), locked = useRef(false);
  async function request(change = null) {
    if (!workspaceId || locked.current) return;
    locked.current = true; setBusy(true); setError(''); setMessage('');
    const token = getToken(), id = ++requestId.current;
    const current = () => alive.current && token === getToken() && id === requestId.current;
    try {
      const result = change ? await api.saveMcpPolicy(workspaceId, change) : await api.getMcpPolicy(workspaceId);
      if (current()) { setPolicy(result); if (change) setMessage('MCP access settings saved.'); }
    } catch (e) {
      if (current()) { setError(typeof e?.message === 'string' ? e.message : 'Could not load MCP settings.'); if (change) setPolicy(null); }
    } finally {
      if (id === requestId.current) { locked.current = false; if (current()) setBusy(false); }
    }
  }
  useEffect(() => {
    alive.current = true; request();
    return () => { alive.current = false; ++requestId.current; locked.current = false; };
  }, [workspaceId]);
  function change(action, enabled, employee = null) {
    if (!policy || busy || locked.current || (action === 'workspace' && enabled && !policy.can_enable)) return;
    const prompt = action === 'workspace'
      ? (enabled ? 'Enable MCP connection access for authorised employees?' : 'Disable MCP access for this workspace? Existing connections will be denied on their next request.')
      : action==='invite' ? (enabled?`Invite ${employee.name} to verify their own identity? They will see a link in ClockBook. This does not grant MCP access.`:`Cancel the invitation for ${employee.name}?`)
      : action==='write' ? (enabled?`Allow ${employee.name} to prepare task and planning proposals? Actual changes still require their approval in ClockBook.`:`Disable task and planning proposals for ${employee.name}?`)
      : (enabled ? `Authorise the verified identity for ${employee.name}?` : `Revoke MCP access for ${employee.name}?`);
    if (!window.confirm(prompt)) return;
    request({action, enabled, expected_revision: policy.revision, ...(employee ? {member_id:employee.id} : {})});
  }
  const employees = policy?.employees || [];
  const visible = employees.filter(e => e.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <div style={{maxWidth:1000}}>
    <div className="cb-hint" style={{marginBottom:10}}>Invite employees to link their work account, then authorise their connection and optionally enable task and planning proposals.</div>
    {policy && <>
      <div style={{border:'1px solid var(--line)',borderRadius:9,padding:12,marginBottom:10}}>
        <div className="cb-label" style={{fontWeight:600,marginBottom:8}}>Workspace access</div>
        <label style={{display:'flex',alignItems:'center',gap:8}}><input type="checkbox" checked={policy.enabled} disabled={busy || !policy.can_manage_workspace || (!policy.enabled && !policy.can_enable)} onChange={e=>change('workspace',e.target.checked)}/> Enable MCP connection access</label>
        {policy.can_manage_workspace&&!policy.can_enable && <div className="cb-hint" style={{marginTop:6}}>Activation requires deployment approval. Employee access can be configured in advance.</div>}
        <div className="cb-hint" style={{marginTop:6}}>Workspace policy: <strong>{policy.enabled?'Enabled':'Disabled'}</strong>. A separate deployment safety switch must also be enabled.</div>
      </div>
      <div style={{border:'1px solid var(--line)',borderRadius:9,padding:12,marginBottom:10}}>
        <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)} style={{display:'flex',alignItems:'center',justifyContent:'space-between',width:'100%',gap:10,border:0,background:'transparent',color:'inherit',textAlign:'left',padding:0,cursor:'pointer'}}>
          <span><span className="cb-label" style={{fontWeight:600}}>Authorised employees ({employees.filter(e=>e.authorized).length})</span><span className="cb-hint" style={{display:'block',marginTop:3}}>Invite, authorise and manage proposal permissions.</span></span><span className="cb-hint">{expanded?'Hide staff ▴':'Show staff ▾'}</span>
        </button>
        {expanded && <div style={{marginTop:12}}>
          {!policy.enrollment_available&&<div className="cb-hint" style={{marginBottom:8}}>New identity linking is not configured for this deployment.</div>}
          <input aria-label="Search employees" placeholder="Search employees" className="cb-input" style={{maxWidth:360,marginBottom:8}} value={search} onChange={e=>setSearch(e.target.value)}/>
          <div style={{maxHeight:300,overflowY:'auto'}}>{visible.map(e=><div key={e.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,padding:'7px 2px',borderBottom:'1px solid var(--line)'}}>
            <span><span style={{fontWeight:550}}>{e.name}</span><span className="cb-hint" style={{display:'block'}}>{e.authorized?'Authorised':e.identity_ready?'Ready to authorise':e.can_revoke?'Identity requires review':e.invited?'Awaiting employee verification':'Identity not linked'}</span></span>
            <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',justifyContent:'flex-end'}}>
              {e.authorized&&<label style={{display:'flex',alignItems:'center',gap:5,fontSize:12}}><input type="checkbox" checked={e.write_allowed} disabled={busy} onChange={event=>change('write',event.target.checked,e)}/> Task proposals</label>}
              {e.identity_ready||e.can_revoke?<button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>change('employee',!e.can_revoke,e)}>{e.can_revoke?'Revoke':'Authorise'}</button>
                :<button type="button" className="cb-btn cb-btn-sm" disabled={busy||(!e.can_invite&&!e.invited)} onClick={()=>change('invite',!e.invited,e)}>{e.invited?'Cancel invitation':'Invite to link'}</button>}
            </div>
          </div>)}{!visible.length&&<div className="cb-hint">No matching employees.</div>}</div>
        </div>}
      </div>
    </>}
    {!policy&&!error&&<div className="cb-hint">Loading MCP settings…</div>}
    {error&&<div role="alert" className="cb-error" style={{marginBottom:8}}>{error}</div>}
    {message&&<div role="status" className="cb-hint" style={{marginBottom:8}}>{message}</div>}
    <button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>request()}>{busy?'Working…':'Reload settings'}</button>
  </div>;
}


export function McpEnrollmentButton({workspaceId,memberId}){
  const [available,setAvailable]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let alive=true;
    const token=getToken();
    setAvailable(false);setError('');
    async function refresh(){
      try{const result=await api.getMcpEnrollment();if(alive&&token===getToken())setAvailable(result.available===true);}catch{}
    }
    if(workspaceId&&memberId){refresh();window.addEventListener('focus',refresh);}
    return()=>{alive=false;window.removeEventListener('focus',refresh);};
  },[workspaceId,memberId]);
  async function link(){
    if(busy)return;
    setBusy(true);setError('');
    const token=getToken();
    try{const result=await api.startMcpEnrollment();if(token===getToken())window.location.assign(result.url);}
    catch(e){setError(e.message||'Could not start identity verification.');setBusy(false);}
  }
  if(!available)return null;
  return <div style={{display:'flex',flexDirection:'column',gap:3}}><button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={link}>{busy?'Opening verification…':'Link MCP account'}</button>{error&&<small role="alert" style={{color:'var(--danger)',maxWidth:220}}>{error}</small>}</div>;
}
