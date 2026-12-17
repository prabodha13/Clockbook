import { useEffect, useRef, useState } from 'react';
import { api, getToken } from './api.js';

export default function McpSettings({ workspaceId,demoAdmin=false }) {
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
      const result = change ? await api.saveMcpPolicy(workspaceId, change,demoAdmin) : await api.getMcpPolicy(workspaceId,demoAdmin);
      // Hide the panel instead of displaying a full-privilege snapshot if an
      // older server does not support the restricted demo-admin request.
      if (demoAdmin && result?.can_manage_workspace !== false) throw new Error('Admin-mode MCP settings are unavailable. Reload after the deployment is updated.');
      if (current()) { setPolicy(result); if (change) setMessage('MCP access settings saved.'); }
    } catch (e) {
      if (current()) { setError(typeof e?.message === 'string' ? e.message : 'Could not load MCP settings.'); if (change) setPolicy(null); }
    } finally {
      if (id === requestId.current) { locked.current = false; if (current()) setBusy(false); }
    }
  }
  useEffect(() => {
    alive.current = true; setPolicy(null); request();
    return () => { alive.current = false; ++requestId.current; locked.current = false; };
  }, [workspaceId,demoAdmin]);
  function change(action, enabled, employee = null) {
    if (!policy || busy || locked.current || (action === 'workspace' && (demoAdmin || !policy.can_manage_workspace || (enabled && !policy.can_enable)))) return;
    const prompt = action === 'workspace'
      ? (enabled ? 'Enable MCP connection access for authorised employees?' : 'Disable MCP access for this workspace? Existing connections will be denied on their next request.')
      : action==='invite' ? (enabled?`Invite ${employee.name} to verify their own identity? They will receive a notification in ClockBook. This does not grant MCP access.`:`Cancel the invitation for ${employee.name}?`)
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
        {!demoAdmin&&policy.can_manage_workspace&&<label style={{display:'flex',alignItems:'center',gap:8}}><input type="checkbox" checked={policy.enabled} disabled={busy || (!policy.enabled && !policy.can_enable)} onChange={e=>change('workspace',e.target.checked)}/> Enable MCP connection access</label>}
        {!demoAdmin&&policy.can_manage_workspace&&!policy.can_enable && <div className="cb-hint" style={{marginTop:6}}>Activation requires deployment approval. Employee access can be configured in advance.</div>}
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


// Invitations are discovered while the employee is in ClockBook. The notice
// does not open an external sign-in until the employee explicitly accepts.
export function McpEnrollmentNotice({workspaceId,memberId}){
  const [notice,setNotice]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(false),linking=useRef(false);
  const snoozeKey=`clockbook-mcp-invitation-snooze:${workspaceId}:${memberId}`;
  useEffect(()=>{
    let current=true,inFlight=false,lastCheck=0;
    alive.current=true;
    const token=getToken();
    async function refresh(force=false){
      if(!current||!token||token!==getToken()||document.visibilityState==='hidden'||
        inFlight||linking.current||(!force&&Date.now()-lastCheck<10000))return;
      inFlight=true;lastCheck=Date.now();
      try{
        const result=await api.getMcpEnrollment();
        if(!current||token!==getToken())return;
        if(!result.available){setNotice(null);setError('');return;}
        const ref=result.invitation_ref||'active';
        let deferred=false;
        try{
          const saved=JSON.parse(sessionStorage.getItem(snoozeKey)||'null');
          deferred=saved?.ref===ref&&Number(saved.until)>Date.now();
        }catch{}
        setNotice(deferred?null:ref);
      }catch(e){
        if(current&&token===getToken()&&e?.status===401)setNotice(null);
      }finally{inFlight=false;}
    }
    const check=()=>refresh();
    if(workspaceId&&memberId&&token){
      refresh(true);
      window.addEventListener('focus',check);
      document.addEventListener('visibilitychange',check);
    }
    const interval=workspaceId&&memberId&&token?window.setInterval(check,60000):null;
    return()=>{
      current=false;alive.current=false;
      if(interval!==null)window.clearInterval(interval);
      window.removeEventListener('focus',check);
      document.removeEventListener('visibilitychange',check);
    };
  },[workspaceId,memberId,snoozeKey]);
  function later(){
    if(linking.current)return;
    try{sessionStorage.setItem(snoozeKey,JSON.stringify({ref:notice,until:Date.now()+30*60000}));}catch{}
    setNotice(null);setError('');
  }
  async function link(){
    if(linking.current||!notice)return;
    linking.current=true;setBusy(true);setError('');
    const token=getToken();
    try{
      const result=await api.startMcpEnrollment();
      if(!alive.current||token!==getToken())return;
      const redirect=new URL(result.url).searchParams.get('redirect_uri');
      // Session storage is origin-specific. An alternative ClockBook hostname
      // cannot complete this flow using the original browser session.
      if(!redirect||new URL(redirect).origin!==window.location.origin){
        setError('Open ClockBook using its configured sign-in address and try again. [MCP-LINK-BROWSER-ORIGIN]');
        return;
      }
      window.location.assign(result.url);
    }catch(e){
      if(alive.current&&token===getToken())setError(e.message||'Could not start identity verification.');
    }finally{
      linking.current=false;
      if(alive.current&&token===getToken())setBusy(false);
    }
  }
  if(!notice)return null;
  return <div className="cb-notice" style={{flexWrap:'wrap'}} role="region" aria-label="ClockBook MCP invitation">
    <div style={{flex:'1 1 260px'}}>
      <div role="status"><strong>Connect ClockBook to Claude</strong><div>Your administrator has invited you to link your work account. Verify your identity to request access.</div></div>
      {error&&<div role="alert" style={{color:'var(--red)',marginTop:4}}>{error}</div>}
    </div>
    <div style={{display:'flex',gap:8,flexShrink:0,flexWrap:'wrap'}}>
      <button type="button" className="cb-btn cb-btn-sm cb-btn-primary" disabled={busy} onClick={link}>{busy?'Opening verification…':'Link account'}</button>
      <button type="button" className="cb-btn cb-btn-sm cb-btn-ghost" disabled={busy} onClick={later}>Not now</button>
    </div>
  </div>;
}
