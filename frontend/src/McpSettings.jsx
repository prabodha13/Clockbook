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
      ? (enabled ? 'Enable MCP connection access for authorised employees? No operational tools are available in Phase 1.' : 'Disable MCP access for this workspace? Existing connections will be denied on their next request.')
      : (enabled ? `Authorise the provisioned identity for ${employee.name}?` : `Revoke MCP access for ${employee.name}?`);
    if (!window.confirm(prompt)) return;
    request({action, enabled, expected_revision: policy.revision, ...(employee ? {member_id:employee.id} : {})});
  }
  const employees = policy?.employees || [];
  const visible = employees.filter(e => e.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <div style={{maxWidth:1000}}>
    <div className="cb-hint" style={{marginBottom:10}}>Manage individual access through an external OAuth connection. Phase 1 provides authentication only; operational ClockBook tools are not exposed.</div>
    {policy && <>
      <div style={{border:'1px solid var(--line)',borderRadius:9,padding:12,marginBottom:10}}>
        <div className="cb-label" style={{fontWeight:600,marginBottom:8}}>Workspace access</div>
        <label style={{display:'flex',alignItems:'center',gap:8}}><input type="checkbox" checked={policy.enabled} disabled={busy || (!policy.enabled && !policy.can_enable)} onChange={e=>change('workspace',e.target.checked)}/> Enable MCP connection access</label>
        {!policy.can_enable && <div className="cb-hint" style={{marginTop:6}}>Activation requires deployment approval. Employee access can be configured in advance.</div>}
        <div className="cb-hint" style={{marginTop:6}}>Workspace policy: <strong>{policy.enabled?'Enabled':'Disabled'}</strong>. A separate deployment safety switch must also be enabled.</div>
      </div>
      <div style={{border:'1px solid var(--line)',borderRadius:9,padding:12,marginBottom:10}}>
        <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)} style={{display:'flex',alignItems:'center',justifyContent:'space-between',width:'100%',gap:10,border:0,background:'transparent',color:'inherit',textAlign:'left',padding:0,cursor:'pointer'}}>
          <span><span className="cb-label" style={{fontWeight:600}}>Authorised employees ({employees.filter(e=>e.authorized).length})</span><span className="cb-hint" style={{display:'block',marginTop:3}}>Grant or revoke access for provisioned employee identities.</span></span><span className="cb-hint">{expanded?'Hide staff ▴':'Show staff ▾'}</span>
        </button>
        {expanded && <div style={{marginTop:12}}>
          <input aria-label="Search employees" placeholder="Search employees" className="cb-input" style={{maxWidth:360,marginBottom:8}} value={search} onChange={e=>setSearch(e.target.value)}/>
          <div style={{maxHeight:300,overflowY:'auto'}}>{visible.map(e=><div key={e.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,padding:'7px 2px',borderBottom:'1px solid var(--line)'}}>
            <span><span style={{fontWeight:550}}>{e.name}</span><span className="cb-hint" style={{display:'block'}}>{e.authorized?'Authorised':e.identity_ready?'Ready to authorise':e.can_revoke?'Identity requires review':'Identity not provisioned'}</span></span>
            <button type="button" className="cb-btn cb-btn-sm" disabled={busy||(!e.identity_ready&&!e.can_revoke)} onClick={()=>change('employee',!e.can_revoke,e)}>{e.can_revoke?'Revoke':'Authorise'}</button>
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
